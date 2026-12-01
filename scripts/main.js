const MODULE_ID = "foundry-spellcasting-enricher";
const ENRICHER_ID = `${MODULE_ID}.spellcasting`;

Hooks.once("init", () => {
  CONFIG.TextEditor.enrichers ??= [];
  CONFIG.TextEditor.enrichers.push({
    id: ENRICHER_ID,
    pattern: /\\[\\[\\/spellcasting(?:\\s+(?<config>[^\\]]+))?\\]\\]/gi,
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

async function resolveActor(config, relativeTo) {
  const target = config?.trim();
  if (target) {
    const uuid = target.startsWith("@") ? target.slice(1) : target;
    const document = await fromUuid(uuid);
    return document instanceof Actor ? document : null;
  }

  if (relativeTo instanceof Actor) return relativeTo;
  if (relativeTo instanceof Item && relativeTo.parent instanceof Actor) return relativeTo.parent;
  return null;
}

function renderSpellcastingBlock(actor) {
  const spells = actor.items
    .filter(item => item.type === "spell")
    .sort((a, b) => {
      const levelDifference = (a.system.level ?? 0) - (b.system.level ?? 0);
      return levelDifference || a.name.localeCompare(b.name);
    });

  if (!spells.length) return null;

  const ability = actor.spellcastingAbility
    ?? actor.system.attributes?.spellcasting
    ?? "int";
  const abilityLabel = CONFIG.DND5E.abilities[ability]?.label ?? ability.toUpperCase();
  const abilityMod = actor.system.abilities?.[ability]?.mod ?? 0;
  const proficiency = actor.system.attributes?.prof ?? 0;
  const spellAttack = proficiency + abilityMod;
  const spellSaveDC = 8 + spellAttack;

  const block = document.createElement("section");
  block.classList.add("spellcasting-enricher", "dnd5e2");

  const intro = document.createElement("p");
  const strong = document.createElement("strong");
  strong.textContent = "Spellcasting.";
  intro.append(strong, document.createTextNode(
    ` ${actor.name} is a spellcaster. Its spellcasting ability is ${abilityLabel} ` +
    `(spell save DC ${spellSaveDC}, +${spellAttack} to hit with spell attacks).`
  ));
  block.append(intro);

  const groups = new Map();
  for (const spell of spells) {
    const level = Number(spell.system.level ?? 0);
    if (!groups.has(level)) groups.set(level, []);
    groups.get(level).push(spell);
  }

  for (const [level, entries] of groups) {
    const line = document.createElement("p");
    const label = document.createElement("strong");
    if (level === 0) {
      label.textContent = "Cantrips (at will): ";
    } else {
      const slots = actor.system.spells?.[`spell${level}`];
      const slotCount = Number(slots?.max ?? 0);
      label.textContent = `${ordinal(level)} level${slotCount ? ` (${slotCount} slots)` : ""}: `;
    }
    line.append(label);

    entries.forEach((spell, index) => {
      if (index) line.append(document.createTextNode(", "));
      line.append(createSpellLink(spell));
    });
    block.append(line);
  }

  return block;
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

function ordinal(value) {
  const suffix = value % 100 >= 11 && value % 100 <= 13
    ? "th"
    : ({1:"st", 2:"nd", 3:"rd"}[value % 10] ?? "th");
  return `${value}${suffix}`;
}
