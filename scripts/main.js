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

export function renderSpellcastingBlock(actor) {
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

    const slotSpells = profile.spells.filter(spell =>
      ["spell", "pact"].includes(spell.system.method || "spell")
    );
    const innateSpells = profile.spells.filter(spell =>
      ["innate", "atwill"].includes(spell.system.method)
    );
    const hasSlotCasting = slotSpells.some(spell => Number(spell.system.level ?? 0) > 0);
    const innateAtWill = innateSpells.filter(spell => getSpellFrequencyLabel(spell) === "At Will");
    const innateLimited = innateSpells.filter(spell => getSpellFrequencyLabel(spell) !== "At Will");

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
      appendSpellEntries(line, entries, false, false, actor);
      section.append(line);
    }

    if (!hasSlotCasting && innateSpells.length) {
      // Innate-only Actors use frequency groups for every innate spell, including At Will.
      appendFrequencyGroups(section, innateSpells, actor);
    } else if (innateLimited.length) {
      appendFrequencyGroups(section, innateLimited, actor);
    }

    block.append(section);
  }
  return block;
}

function appendFrequencyGroups(section, spells, actor) {
  const groups = new Map();
  for (const spell of spells) {
    const frequency = getSpellFrequencyLabel(spell);
    if (!groups.has(frequency)) groups.set(frequency, []);
    groups.get(frequency).push(spell);
  }
  for (const [frequency, entries] of groups) {
    const line = document.createElement("p");
    const label = document.createElement("strong");
    label.textContent = `${frequency}: `;
    line.append(label);
    appendSpellEntries(line, entries, true, true, actor);
    section.append(line);
  }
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

function appendSpellEntries(line, entries, suppressItemUses = false, showUseCount = false, actor = null) {
  entries.forEach((spell, index) => {
    if (index) line.append(document.createTextNode(", "));
    line.append(createSpellLink(spell));
    const activityLabels = getSpellUsesLabels(spell, actor)
      .filter(label => !suppressItemUses || label !== spell.system.uses?.label);
    if (activityLabels.length) {
      line.append(document.createTextNode(` (${activityLabels.join("; ")})`));
    }
    if (showUseCount) {
      const count = Number(spell.system.uses?.max);
      if (Number.isFinite(count) && count > 0) {
        line.append(document.createTextNode(`(${count})`));
      }
    }
  });
}

function createSpellLink(spell) {
  const link = document.createElement("a");
  link.classList.add("content-link");
  link.dataset.uuid = spell.uuid;
  link.dataset.link = "true";
  link.dataset.type = "Item";
  link.textContent = spell.name;
  return link;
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
  // Cast activities can live on a feature or item and point to a separate Spell Item.
  if (actor && spell.uuid) {
    for (const item of getCollectionValues(actor.items)) {
      for (const activity of getActivities(item)) {
        if (activity.type !== "cast" || activity.spell?.uuid !== spell.uuid) continue;
        addUsesLabel(activity);
      }
    }
  }
  return [...labels];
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
