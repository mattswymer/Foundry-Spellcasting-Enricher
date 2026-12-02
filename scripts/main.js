const MODULE_ID = "foundry-spellcasting-enricher";
const ENRICHER_ID = `${MODULE_ID}.spellcasting`;

Hooks.once("init", () => {
  CONFIG.TextEditor.enrichers ??= [];
  CONFIG.TextEditor.enrichers.push({
    id: ENRICHER_ID,
    pattern: /\[\[\/spellcasting(?:\s+(?<config>[^\]]+))?\]\]/gi,
    enricher: enrichSpellcasting
  });
});

async function enrichSpellcasting(match, options = {}) {
  const actor = await resolveActor(match.groups?.config, options.relativeTo);
  if (!actor) {
    console.warn(`[${MODULE_ID}] Could not resolve an Actor for ${match[0]}.`);
    return null;
  }
  return renderSpellcastingBlock(actor);
}

export async function resolveActor(config, relativeTo) {
  const target = config?.trim();
  if (target) {
    const uuid = target.startsWith("@") ? target.slice(1) : target;
    try {
      const document = await fromUuid(uuid);
      return document instanceof Actor ? document : null;
    } catch (error) {
      console.warn(`[${MODULE_ID}] Unable to resolve Actor UUID "${uuid}".`, error);
      return null;
    }
  }
  if (relativeTo instanceof Actor) return relativeTo;
  if (relativeTo instanceof Item && relativeTo.parent instanceof Actor) return relativeTo.parent;
  return null;
}

export async function renderSpellcastingBlock(actor) {
  const spells = actor.items
    .filter(item => item.type === "spell")
    .sort((a, b) => (a.system.level ?? 0) - (b.system.level ?? 0) || a.name.localeCompare(b.name));
  if (!spells.length) return null;

  const block = document.createElement("section");
  block.classList.add("spellcasting-enricher", "dnd5e2");
  const profiles = new Map();

  for (const spell of spells) {
    const profile = getSpellcastingProfile(actor, spell);
    const key = [profile.classIdentifier, profile.ability].join("|");
    if (!profiles.has(key)) profiles.set(key, { ...profile, spells: [] });
    profiles.get(key).spells.push(spell);
  }

  for (const profile of profiles.values()) {
    const section = document.createElement("div");
    section.classList.add("spellcasting-enricher__profile");
    const intro = document.createElement("p");
    intro.append(document.createTextNode(
      `The ${actor.name} casts one of the following spells, using ${profile.abilityLabel} as the spellcasting ability (spell save DC ${profile.saveDC}, ${getSpellAttackLabel(profile.spells, profile.attack)} to hit):`
    ));
    section.append(intro);

    const activityFrequencySpells = profile.spells.filter(spell =>
      getCastActivitySpellFrequency(actor, spell) !== null
    );
    const activityFrequencySet = new Set(activityFrequencySpells);
    const slotSpells = profile.spells.filter(spell =>
      ["spell", "pact"].includes(spell.system.method || "spell") && !activityFrequencySet.has(spell)
    );
    const innateSpells = profile.spells.filter(spell =>
      ["innate", "atwill"].includes(spell.system.method) && !activityFrequencySet.has(spell)
    );
    const hasSlotCasting = slotSpells.some(spell => Number(spell.system.level ?? 0) > 0);
    const innateAtWill = innateSpells.filter(spell => getSpellFrequencyLabel(spell) === "At Will");
    const innateLimited = innateSpells.filter(spell => getSpellFrequencyLabel(spell) !== "At Will");
    const frequencySpells = hasSlotCasting
      ? [...activityFrequencySpells, ...innateLimited]
      : [...activityFrequencySpells, ...innateSpells];

    const slotGroups = new Map();
    for (const spell of slotSpells) {
      const level = Number(spell.system.level ?? 0);
      if (!slotGroups.has(level)) slotGroups.set(level, []);
      slotGroups.get(level).push(spell);
    }

    // In a mixed stat block, at-will innate spells are listed with cantrips.
    if (hasSlotCasting && innateAtWill.length) {
      if (!slotGroups.has(0)) slotGroups.set(0, []);
      slotGroups.get(0).push(...innateAtWill);
    }

    for (const [level, entries] of [...slotGroups].sort((a, b) => a[0] - b[0])) {
      const line = document.createElement("p");
      const label = document.createElement("strong");
      if (level === 0) {
        label.textContent = "Cantrips (at will): ";
      } else {
        const slotLabel = getSlotLabel(actor, level, entries.some(spell => spell.system.method === "pact") ? "pact" : "spell");
        label.textContent = `${ordinal(level)} level${slotLabel}: `;
      }
      line.append(label);
      await appendSpellEntries(line, entries, false, false, actor);
      section.append(line);
    }

    if (frequencySpells.length) {
      // Activity-linked spells and innate spells use their configured frequency groups.
      await appendFrequencyGroups(section, frequencySpells, actor);
    }

    block.append(section);
  }
  return block;
}

async function appendFrequencyGroups(section, spells, actor) {
  const groups = new Map();
  for (const spell of spells) {
    const frequency = getCastActivitySpellFrequency(actor, spell)?.frequency || getSpellFrequencyLabel(spell);
    if (!groups.has(frequency)) groups.set(frequency, []);
    groups.get(frequency).push(spell);
  }
  const orderedGroups = [...groups].sort(([a], [b]) => compareFrequencies(a, b));
  for (const [frequency, entries] of orderedGroups) {
    const line = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = `${frequency}: `;
    line.append(label);
    await appendSpellEntries(line, entries, true, true, actor);
    section.append(line);
  }
}

function compareFrequencies(a, b) {
  const rank = frequency => {
    const normalized = String(frequency).trim().toLowerCase().replaceAll("-", " ");
    if (normalized === "at will") return [0, 0, normalized];
    const daily = normalized.match(/^(\\d+)\\s*\\/\\s*(day|dawn|dusk)$/);
    if (daily) return [1, -Number(daily[1]), daily[2]];
    return [2, 0, normalized];
  };
  const left = rank(a);
  const right = rank(b);
  return left[0] - right[0] || left[1] - right[1] || left[2].localeCompare(right[2]);
}

export function getSpellcastingProfile(actor, spell) {
  const classIdentifier = spell.system.classIdentifier || "";
  const spellcastingClass = classIdentifier ? actor.spellcastingClasses?.[classIdentifier] : null;
  const ability = spell.system.ability || spellcastingClass?.system?.spellcasting?.ability
    || actor.spellcastingAbility || actor.system.attributes?.spellcasting || "int";
  const abilityData = actor.system.abilities?.[ability];
  const proficiency = Number(actor.system.attributes?.prof ?? 0);
  const abilityModifier = Number(abilityData?.mod ?? 0);
  const classSpellcasting = spellcastingClass?.system?.spellcasting;
  const usesClassAbility = classSpellcasting?.ability === ability;
  const attack = Number(usesClassAbility
    ? classSpellcasting.attack ?? abilityData?.attack?.value ?? (proficiency + abilityModifier)
    : abilityData?.attack?.value
      ?? (proficiency + abilityModifier + Number(abilityData?.attack?.bonus ?? 0)
        + Number(actor.conditionRollReduction ?? 0)));
  const saveDC = Number(usesClassAbility
    ? classSpellcasting.save ?? abilityData?.dc ?? (8 + proficiency + abilityModifier)
    : abilityData?.dc ?? (8 + proficiency + abilityModifier));
  return {
    classIdentifier,
    className: spellcastingClass?.name ?? "",
    method: spell.system.method ?? "",
    ability,
    abilityLabel: CONFIG.DND5E.abilities[ability]?.label ?? ability.toUpperCase(),
    attack,
    saveDC
  };
}

export function getSpellFrequencyLabel(spell) {
  return spell.system.uses?.label || "At Will";
}

async function appendSpellEntries(line, entries, suppressItemUses = false, showUseCount = false, actor = null) {
  for (const [index, spell] of entries.entries()) {
    if (index) line.append(document.createTextNode(", "));
    line.append(await createSpellLink(spell, actor));
    const activityLabels = getSpellUsesLabels(spell)
      .filter(label => !suppressItemUses || label !== spell.system.uses?.label);
    const linkedCastData = getLinkedCastActivityData(actor, spell);
    const linkedCastLabels = linkedCastData
      .filter(entry => entry.frequency && !showUseCount)
      .map(entry => entry.frequency);
    const labels = [...new Set([...activityLabels, ...linkedCastLabels])];
    if (labels.length) {
      line.append(document.createTextNode(` (${labels.join("; ")})`));
    }
    if (showUseCount) {
      const castUse = linkedCastData.find(entry => entry.max > 0);
      const max = castUse?.max ?? Number(spell.system.uses?.max);
      const spent = castUse?.spent ?? Number(spell.system.uses?.spent ?? 0);
      if (Number.isFinite(max) && max > 0) {
        const remaining = Math.max(0, max - (Number.isFinite(spent) ? spent : 0));
        line.append(document.createTextNode(castUse ? ` (${remaining})` : `(${remaining})`));
      }
    }
  }
}

async function createSpellLink(spell, actor) {
  // Match the Actor spellbook: use the cached Spell Item itself, not the
  // parent Cast activity. Item.use() selects the spell's usable activity and
  // runs the same configuration/consumption workflow as clicking the sheet.
  const linkSyntax = `[[/item ${spell.uuid}]]{${spell.name}}`;
  const textEditor = foundry.applications.ux.TextEditor.implementation;
  const enriched = await textEditor.enrichHTML(linkSyntax, { relativeTo: actor });
  return document.createRange().createContextualFragment(enriched);
}

export function getSpellAttackLabel(spells, fallback) {
  const attackBonuses = new Set();
  let hasUnlabeledAttack = false;
  for (const spell of spells) {
    const activities = spell.system.activities?.getByType?.("attack") ?? [];
    for (const activity of activities) {
      if (activity.labels?.toHit) attackBonuses.add(activity.labels.toHit);
      else hasUnlabeledAttack = true;
    }
  }
  if (hasUnlabeledAttack) attackBonuses.add(formatBonus(fallback));
  if (!attackBonuses.size) return formatBonus(fallback);
  return attackBonuses.size === 1 ? attackBonuses.values().next().value : "varies by spell";
}

export function getSpellcastingHeading() {
  return "";
}

export function getSlotLabel(actor, level, method = "spell") {
  if (!["spell", "pact"].includes(method)) return "";
  const slotData = method === "pact"
    ? actor.system.spells?.pact
    : actor.system.spells?.[`spell${level}`];
  if (!slotData) return "";
  if (slotData.level != null && Number(slotData.level) !== level) return "";
  const maximum = Number(slotData.max);
  const remaining = Number(slotData.value ?? maximum);
  if (!Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(remaining)) return "";
  return ` (${remaining}/${maximum} slots)`;
}

export function getSpellUsesLabels(spell, actor = null) {
  const labels = new Set();
  const addUsesLabel = subject => {
    const label = subject?.uses?.label;
    if (label) labels.add(label);
  };
  addUsesLabel(spell.system);
  for (const activity of getActivities(spell)) addUsesLabel(activity);
  for (const entry of getLinkedCastActivityData(actor, spell)) {
    if (entry.frequency) labels.add(entry.frequency);
  }
  return [...labels];
}

function getLinkedCastActivityData(actor, spell) {
  if (!actor || !spell?.uuid) return [];
  const matches = [];
  for (const item of getCollectionValues(actor.items)) {
    for (const activity of getActivities(item)) {
      if (activity.type !== "cast" || !isCastActivityForSpell(item, activity, spell)) continue;
      const uses = activity.uses ?? {};
      const max = Number(uses.max);
      const hasMax = Number.isFinite(max) && max > 0;
      const spentValue = Number(uses.spent ?? 0);
      const spent = Number.isFinite(spentValue) ? spentValue : 0;
      let frequency = uses.label || "";
      if (hasMax && !frequency) {
        const recovery = getCollectionValues(uses.recovery)[0];
        const period = recovery?.period;
        const periodLabels = {
          sr: "Short Rest",
          lr: "Long Rest",
          day: "Day",
          dawn: "Dawn",
          dusk: "Dusk",
          initiative: "Initiative",
          turnStart: "Turn",
          turnEnd: "Turn",
          turn: "Turn"
        };
        if (period === "recharge") {
          frequency = `${max}/Recharge ${recovery.formula || "6"}`;
        } else {
          // Activity-use pools without an explicit recovery period use the common daily statblock convention.
          frequency = `${max}/${periodLabels[period] || "Day"}`;
        }
      } else if (!hasMax && activity.spell?.level == null) {
        frequency = "At-Will";
      }
      matches.push({ activity, ownerItem: item, frequency, max: hasMax ? max : 0, spent });
    }
  }
  return matches;
}

function isCastActivityForSpell(ownerItem, activity, spell) {
  // Actor exports preserve dnd5e's relative cachedFor link, while the Cast activity's
  // spell UUID can still point at the source Actor ID from before import.
  if (activity.spell?.uuid === spell.uuid) return true;
  const cachedFor = spell.flags?.dnd5e?.cachedFor
    ?? spell._source?.flags?.dnd5e?.cachedFor;
  if (!cachedFor || !ownerItem?.id) return false;
  const activityId = activity.id ?? activity._id;
  if (!activityId) return false;
  return cachedFor.endsWith(`.Item.${ownerItem.id}.Activity.${activityId}`);
}

function getCastActivitySpellFrequency(actor, spell) {
  return getLinkedCastActivityData(actor, spell).find(entry => entry.frequency) ?? null;
}

function getActivities(item) {
  return getCollectionValues(item?.system?.activities);
}

function getCollectionValues(collection) {
  if (!collection) return [];
  if (Array.isArray(collection)) return collection;
  if (Array.isArray(collection.contents)) return collection.contents;
  if (typeof collection.values === "function") return [...collection.values()];
  return [];
}

export function getSpellUsesLabel(spell) {
  return getSpellUsesLabels(spell).join("; ");
}

export function formatBonus(value) {
  return value >= 0 ? `+${value}` : String(value);
}

export function ordinal(value) {
  const suffix = value % 100 >= 11 && value % 100 <= 13
    ? "th"
    : ({ 1: "st", 2: "nd", 3: "rd" }[value % 10] ?? "th");
  return `${value}${suffix}`;
}
