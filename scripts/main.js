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
  const abilityProfiles = new Map();
  const displayedSlotPools = new Set();

  for (const spell of spells) {
    const profile = getSpellcastingProfile(actor, spell);
    const abilityKey = [profile.classIdentifier, profile.ability].join("|");
    const methodKey = profile.method || "spell";
    if (!abilityProfiles.has(abilityKey)) {
      abilityProfiles.set(abilityKey, { ...profile, methods: new Map() });
    }
    const abilityProfile = abilityProfiles.get(abilityKey);
    if (!abilityProfile.methods.has(methodKey)) {
      abilityProfile.methods.set(methodKey, { ...profile, spells: [] });
    }
    abilityProfile.methods.get(methodKey).spells.push(spell);
  }

  for (const abilityProfile of abilityProfiles.values()) {
    const section = document.createElement("div");
    section.classList.add("spellcasting-enricher__profile");
    const intro = document.createElement("p");
    intro.append(document.createTextNode(
      `The ${abilityProfile.className || actor.name}'s spellcasting ability is ${abilityProfile.abilityLabel} ` +
      `(spell save DC ${abilityProfile.saveDC}, ${getSpellAttackLabel(
        [...abilityProfile.methods.values()].flatMap(profile => profile.spells),
        abilityProfile.attack
      )} to hit with spell attacks).`
    ));
    section.append(intro);

    for (const profile of abilityProfile.methods.values()) {
      const headingText = getSpellcastingHeading(profile.method);
      if (headingText) {
        const methodHeading = document.createElement("p");
        const heading = document.createElement("strong");
        heading.textContent = headingText;
        methodHeading.append(heading);
        section.append(methodHeading);
      }

      if (["innate", "atwill"].includes(profile.method)) {
        const frequencyGroups = new Map();
        for (const spell of profile.spells) {
          const frequency = getSpellFrequencyLabel(spell);
          if (!frequencyGroups.has(frequency)) frequencyGroups.set(frequency, []);
          frequencyGroups.get(frequency).push(spell);
        }
        for (const [frequency, entries] of frequencyGroups) {
          const line = document.createElement("p");
          const label = document.createElement("strong");
          label.textContent = profile.method === "atwill" && frequency === "At Will" ? "" : `${frequency}: `;
          line.append(label);
          appendSpellEntries(line, entries, true);
          section.append(line);
        }
        continue;
      }

      const groups = new Map();
      for (const spell of profile.spells) {
        const level = Number(spell.system.level ?? 0);
        if (!groups.has(level)) groups.set(level, []);
        groups.get(level).push(spell);
      }
      for (const [level, entries] of groups) {
        const line = document.createElement("p");
        const label = document.createElement("strong");
        if (level === 0) label.textContent = "Cantrips (at will): ";
        else {
          const slotPoolKey = `${profile.method}|${level}`;
          const slotLabel = displayedSlotPools.has(slotPoolKey)
            ? ""
            : getSlotLabel(actor, level, profile.method);
          if (slotLabel) displayedSlotPools.add(slotPoolKey);
          label.textContent = `${ordinal(level)} level${slotLabel}: `;
        }
        line.append(label);
        appendSpellEntries(line, entries, false);
        section.append(line);
      }
    }
    block.append(section);
  }
  return block;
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

function appendSpellEntries(line, entries, suppressItemUses = false) {
  entries.forEach((spell, index) => {
    if (index) line.append(document.createTextNode(", "));
    line.append(createSpellLink(spell));
    const activityLabels = getSpellUsesLabels(spell)
      .filter(label => !suppressItemUses || label !== spell.system.uses?.label);
    if (activityLabels.length) {
      line.append(document.createTextNode(` (${activityLabels.join("; ")})`));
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

export function getSpellcastingHeading(method) {
  return ({
    atwill: "At-Will Spellcasting.",
    innate: "Innate Spellcasting.",
    pact: "Pact Magic.",
    ritual: "Ritual Spellcasting."
  })[method] ?? "";
}

export function getSlotLabel(actor, level, method) {
  if (!["spell", "pact"].includes(method)) return "";
  const slotData = method === "pact"
    ? actor.system.spells?.pact
    : actor.system.spells?.[`spell${level}`];
  if (!slotData) return "";
  if (slotData.level != null && Number(slotData.level) !== level) return "";
  const maximum = Number(slotData.max);
  const remaining = Number(slotData.value ?? maximum);
  if (!Number.isFinite(maximum) || maximum <= 0 || !Number.isFinite(remaining)) return "";
  const poolName = method === "pact" ? " pact" : " shared";
  return ` (${remaining}/${maximum}${poolName} slots)`;
}

export function getSpellUsesLabels(spell) {
  const labels = new Set();
  const itemLabel = spell.system.uses?.label;
  if (itemLabel) labels.add(itemLabel);
  for (const activity of spell.system.activities ?? []) {
    const label = activity.uses?.label;
    if (!label) continue;
    const activityLabel = activity.name ? `${activity.name}: ${label}` : label;
    labels.add(activityLabel);
  }
  return [...labels];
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
