import test from "node:test";
import assert from "node:assert/strict";

let initCallback;
globalThis.Hooks = { once(event, callback) { if (event === "init") initCallback = callback; } };
globalThis.Actor = class Actor {};
globalThis.Item = class Item {};
globalThis.CONFIG = {
  DND5E: {
    abilities: {
      int: { label: "Intelligence" },
      wis: { label: "Wisdom" },
      cha: { label: "Charisma" }
    }
  }
};

const {
  formatBonus,
  getSpellcastingProfile,
  getSpellcastingHeading,
  getSlotLabel,
  getSpellAttackLabel,
  getSpellUsesLabel,
  getSpellUsesLabels,
  getSpellFrequencyLabel,
  ordinal,
  resolveActor,
  renderSpellcastingBlock
} = await import("../scripts/main.js");

test("uses the spell's explicit ability before its class ability", () => {
  const actor = {
    items: [],
    spellcastingClasses: {
      wizard: { name: "Wizard", system: { spellcasting: { ability: "int" } } }
    },
    spellcastingAbility: "wis",
    system: {
      attributes: { prof: 3, spellcasting: "wis" },
      abilities: { cha: { mod: 4 } }
    }
  };
  const spell = {
    system: {
      classIdentifier: "wizard",
      ability: "cha",
      method: "spell"
    }
  };

  const profile = getSpellcastingProfile(actor, spell);
  assert.equal(profile.ability, "cha");
  assert.equal(profile.abilityLabel, "Charisma");
  assert.equal(profile.attack, 7);
  assert.equal(profile.saveDC, 15);
  assert.equal(profile.className, "Wizard");
  assert.equal(profile.method, "spell");
});

test("uses the class spellcasting ability when the spell has no override", () => {
  const actor = {
    spellcastingClasses: {
      cleric: { name: "Cleric", system: { spellcasting: { ability: "wis" } } }
    },
    spellcastingAbility: "int",
    system: {
      attributes: { prof: 2 },
      abilities: { wis: { mod: 3, dc: 14 } }
    }
  };
  const spell = { system: { classIdentifier: "cleric", method: "spell" } };

  const profile = getSpellcastingProfile(actor, spell);
  assert.equal(profile.ability, "wis");
  assert.equal(profile.attack, 5);
  assert.equal(profile.saveDC, 14);
});

test("resolves an explicitly referenced Actor UUID", async () => {
  const actor = new Actor();
  globalThis.fromUuid = async uuid => {
    assert.equal(uuid, "Actor.test");
    return actor;
  };

  assert.equal(await resolveActor("@Actor.test"), actor);
});

test("rejects a UUID that resolves to a non-Actor document", async () => {
  globalThis.fromUuid = async () => ({ documentName: "JournalEntry" });
  assert.equal(await resolveActor("JournalEntry.test"), null);
});

test("uses relative Actor context and rejects unrelated context", async () => {
  const actor = new Actor();
  assert.equal(await resolveActor(undefined, actor), actor);
  assert.equal(await resolveActor(undefined, {}), null);
});

test("formats bonuses and ordinal spell levels", () => {
  assert.equal(formatBonus(5), "+5");
  assert.equal(formatBonus(-2), "-2");
  assert.equal(ordinal(1), "1st");
  assert.equal(ordinal(2), "2nd");
  assert.equal(ordinal(3), "3rd");
  assert.equal(ordinal(11), "11th");
  assert.equal(ordinal(23), "23rd");
});

test("reads the dnd5e statblock label for limited-use spells", () => {
  assert.equal(
    getSpellUsesLabel({ system: { uses: { label: "1/Day" } } }),
    "1/Day"
  );
  assert.equal(getSpellUsesLabel({ system: { uses: {} } }), "");
});

test("prefers dnd5e activity attack labels over the baseline estimate", () => {
  const spells = [{
    system: {
      activities: {
        getByType: () => [{ labels: { toHit: "+8" } }]
      }
    }
  }];
  assert.equal(getSpellAttackLabel(spells, 5), "+8");
});

test("reports differing activity attack bonuses as spell-specific", () => {
  const spells = [
    { system: { activities: { getByType: () => [{ labels: { toHit: "+7" } }] } } },
    { system: { activities: { getByType: () => [{ labels: { toHit: "+8" } }] } } }
  ];
  assert.equal(getSpellAttackLabel(spells, 5), "varies by spell");
});

test("falls back to proficiency plus ability modifier when no attack activity exists", () => {
  assert.equal(getSpellAttackLabel([{ system: { activities: { getByType: () => [] } } }], 6), "+6");
});

test("uses dnd5e's prepared class spell attack and save values", () => {
  const actor = {
    spellcastingClasses: {
      wizard: {
        name: "Wizard",
        system: {
          spellcasting: { ability: "int", attack: 9, save: 17 }
        }
      }
    },
    system: {
      attributes: { prof: 3 },
      abilities: { int: { mod: 4, attack: { bonus: 1 }, dc: 15 } }
    }
  };
  const profile = getSpellcastingProfile(actor, {
    system: { classIdentifier: "wizard", method: "spell" }
  });
  assert.equal(profile.attack, 9);
  assert.equal(profile.saveDC, 17);
});

test("groups innate and at-will spells by frequency rather than spell level", async () => {
  assert.equal(getSpellFrequencyLabel({ system: { level: 1, uses: {} } }), "At Will");
  assert.equal(getSpellFrequencyLabel({ system: { level: 2, uses: { label: "1/Day" } } }), "1/Day");

  const actor = {
    name: "Archmage",
    items: [
      { type: "spell", name: "Invisibility", uuid: "Actor.test.Item.invisibility",
        system: { level: 2, method: "atwill", uses: {}, activities: [] } },
      { type: "spell", name: "Disguise Self", uuid: "Actor.test.Item.disguise",
        system: { level: 1, method: "atwill", uses: {}, activities: [] } },
      { type: "spell", name: "Misty Step", uuid: "Actor.test.Item.misty",
        system: { level: 2, method: "innate", uses: { label: "1/Day" }, activities: [] } },
      { type: "spell", name: "Fly", uuid: "Actor.test.Item.fly",
        system: { level: 3, method: "innate", uses: { label: "1/Day" }, activities: [] } }
    ],
    system: {
      attributes: { prof: 4 },
      abilities: { int: { mod: 5 } },
      spells: {}
    }
  };

  const block = await renderSpellcastingBlock(actor);
  const paragraphs = collectElements(block, element => element.tagName === "p");
  const allText = node => {
    if (node?.nodeType === "text") return node.textContent;
    return (node?.textContent ?? "") + (node?.children ?? []).map(allText).join("");
  };
  const lines = paragraphs.map(allText);
  assert.ok(lines.some(line => line.includes("Disguise Self, Invisibility")));
  assert.ok(lines.some(line => line.includes("1/Day: Misty Step, Fly")));
  assert.ok(!lines.some(line => /1st level|2nd level|3rd level/.test(line)));
});

test("orders innate frequency groups At Will, then highest daily uses first", async () => {
  const makeSpell = (name, frequency) => ({
    type: "spell",
    name,
    uuid: `Actor.test.Item.${name.toLowerCase().replaceAll(" ", "-")}`,
    system: { level: 1, method: "innate", uses: frequency ? { label: frequency } : {}, activities: [] }
  });
  const actor = {
    name: "Guinevere Crewe",
    items: [
      makeSpell("Command", "1/Day"),
      makeSpell("Suggestion", "2/Day"),
      makeSpell("Charm Person", "At Will"),
      makeSpell("Dissonant Whispers", "3/Day"),
      makeSpell("Light", "")
    ],
    system: {
      attributes: { prof: 4 },
      abilities: { cha: { mod: 5 } },
      spells: {}
    }
  };

  const block = await renderSpellcastingBlock(actor);
  const paragraphs = collectElements(block, element => element.tagName === "p");
  const lines = paragraphs.map(element => element.children.map(child =>
    child?.nodeType === "text" ? child.textContent : child?.textContent ?? ""
  ).join(""));
  const frequencyLines = lines.filter(line => /^(At Will|\\d+\\/Day):/.test(line));
  assert.deepEqual(frequencyLines.map(line => line.split(":")[0]), [
    "At Will", "3/Day", "2/Day", "1/Day"
  ]);
});

test("includes activity-level limited-use labels without duplicating item labels", () => {
  const spell = {
    system: {
      uses: { label: "1/Day" },
      activities: [
        { name: "Blast", uses: { label: "Recharge 5–6" } },
        { name: "Ward", uses: { label: "1/Day" } },
        { uses: {} }
      ]
    }
  };
  assert.deepEqual(getSpellUsesLabels(spell), ["1/Day", "Recharge 5–6"]);
  assert.equal(getSpellUsesLabel(spell), "1/Day; Recharge 5–6");
});

test("shows shared spell slots only for leveled spell-method spells", () => {
  const actor = {
    system: {
      spells: {
        spell3: { value: 2, max: 3, type: "spell" }
      }
    }
  };
  assert.equal(getSlotLabel(actor, 3, "spell"), " (2/3 slots)");
  assert.equal(getSlotLabel(actor, 3, "innate"), "");
  assert.equal(getSlotLabel(actor, 0, "spell"), "");
});

test("shows slots only at the pact slot level", () => {
  const actor = {
    system: {
      spells: {
        pact: { value: 2, max: 2, level: 3, type: "pact" }
      }
    }
  };
  assert.equal(getSlotLabel(actor, 3, "pact"), " (2/2 slots)");
  assert.equal(getSlotLabel(actor, 2, "pact"), "");
});

test("uses distinct headings for innate, at-will, pact, and ritual methods", () => {
  assert.equal(getSpellcastingHeading("innate"), "");
  assert.equal(getSpellcastingHeading("atwill"), "");
  assert.equal(getSpellcastingHeading("pact"), "");
  assert.equal(getSpellcastingHeading("ritual"), "");
  assert.equal(getSpellcastingHeading("spell"), "");
});


class MockElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.classes = [];
    this.classList = { add: (...names) => this.classes.push(...names) };
    this.textContent = "";
    this.listeners = {};
  }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener(type, callback) { this.listeners[type] = callback; }
}
globalThis.TextEditor = {
  requestedLinks: [],
  async enrichHTML(content, options) {
    this.requestedLinks.push({ content, options });
    const close = content.indexOf("]]{");
    const uuid = content.slice(8, close);
    const label = content.slice(close + 3, -1);
    return `<a class="content-link" data-uuid="${uuid}">${label}</a>`;
  }
};
globalThis.foundry = {
  applications: { ux: { TextEditor: { implementation: globalThis.TextEditor } } }
};
globalThis.document = {
  createElement: tagName => new MockElement(tagName),
  createTextNode: text => ({ nodeType: "text", textContent: text }),
  createRange: () => ({
    createContextualFragment(html) {
      const fragment = new MockElement("#fragment");
      const match = html.match(/data-uuid="([^"]*)"/);
      const labelStart = html.indexOf(">") + 1;
      const labelEnd = html.indexOf("</a>", labelStart);
      const label = html.slice(labelStart, labelEnd);
      const anchor = new MockElement("a");
      anchor.classList.add("content-link");
      anchor.dataset.uuid = match?.[1] ?? "";
      anchor.textContent = label;
      fragment.append(anchor);
      return fragment;
    }
  })
};

function collectElements(node, predicate, found = []) {
  if (node && predicate(node)) found.push(node);
  for (const child of node?.children ?? []) collectElements(child, predicate, found);
  return found;
}

test("renders sorted spell levels, clickable Item links, slot counts, and limited-use labels", async () => {
  const actor = {
    name: "Arcanist",
    items: [
      {
        type: "spell",
        name: "Shield",
        uuid: "Actor.test.Item.shield",
        system: { level: 1, method: "spell", classIdentifier: "wizard", activities: [] }
      },
      {
        type: "spell",
        name: "Fire Bolt",
        uuid: "Actor.test.Item.firebolt",
        system: { level: 0, method: "spell", classIdentifier: "wizard", activities: [] }
      },
      {
        type: "spell",
        name: "Mage Armor",
        uuid: "Actor.test.Item.armor",
        system: { level: 1, method: "spell", classIdentifier: "wizard", uses: { label: "1/Day" }, activities: [] }
      }
    ],
    spellcastingClasses: {
      wizard: {
        name: "Wizard",
        system: { spellcasting: { ability: "int", attack: 7, save: 15 } }
      }
    },
    spellcastingAbility: "int",
    system: {
      attributes: { prof: 3 },
      abilities: { int: { mod: 2, dc: 13 } },
      spells: { spell1: { value: 2, max: 3 } }
    }
  };

  const block = await renderSpellcastingBlock(actor);
  const links = collectElements(block, element => element.tagName === "a");
  assert.deepEqual(links.map(link => link.textContent), ["Fire Bolt", "Mage Armor", "Shield"]);
  assert.deepEqual(links.map(link => link.dataset.uuid), [
    "Actor.test.Item.firebolt",
    "Actor.test.Item.armor",
    "Actor.test.Item.shield"
  ]);
  assert.ok(links.every(link => link.classes.includes("content-link")));

  const textContent = node => {
    if (node?.nodeType === "text") return node.textContent;
    return (node?.textContent ?? "") + (node?.children ?? []).map(textContent).join("");
  };
  const output = textContent(block);
  assert.match(output, /spell save DC 15, \+7 to hit/);
  assert.match(output, /Cantrips \(at will\):/);
  assert.match(output, /1st level \(2\/3 slots\):/);
  assert.match(output, /Mage Armor \(1\/Day\)/);
});


test("includes the fallback when an attack activity has no prepared to-hit label", () => {
  const spells = [
    { system: { activities: { getByType: () => [{ labels: { toHit: "+8" } }] } } },
    { system: { activities: { getByType: () => [{ labels: {} }] } } }
  ];
  assert.equal(getSpellAttackLabel(spells, 6), "varies by spell");
});


test("registers the enricher with the expected syntax and resolves its callback", async () => {
  const enrichers = [];
  CONFIG.TextEditor = { enrichers };
  initCallback();

  assert.equal(enrichers.length, 1);
  const enricher = enrichers[0];
  assert.equal(enricher.id, "foundry-spellcasting-enricher.spellcasting");
  const pattern = new RegExp(enricher.pattern.source, enricher.pattern.flags.replace("g", ""));
  assert.ok(pattern.test("[[/spellcasting]]"));
  assert.ok(pattern.test("[[/spellcasting @Actor.test]]"));
  assert.equal(pattern.test("[[/spellcasting-extra]]"), false);

  const actor = new Actor();
  actor.name = "Test Mage";
  actor.items = [];
  globalThis.fromUuid = async uuid => {
    assert.equal(uuid, "Actor.test");
    return actor;
  };
  const match = "[[/spellcasting @Actor.test]]".match(pattern);
  assert.equal(await enricher.enricher(match, {}), null);
});

test("resolves an Item's parent Actor as implicit enrichment context", async () => {
  const actor = new Actor();
  const item = new Item();
  item.parent = actor;
  assert.equal(await resolveActor(undefined, item), actor);
});


test("keeps separate class profiles while using the unified statblock format", async () => {
  const makeSpell = (name, classIdentifier, method) => ({
    type: "spell",
    name,
    uuid: `Actor.test.Item.${name.toLowerCase()}`,
    system: { level: 1, classIdentifier, method, activities: [] }
  });
  const actor = {
    name: "Multiclass Mage",
    items: [
      makeSpell("Shield", "wizard", "spell"),
      makeSpell("Cure Wounds", "cleric", "spell"),
      makeSpell("Detect Magic", "wizard", "innate")
    ],
    spellcastingClasses: {
      wizard: { name: "Wizard", system: { spellcasting: { ability: "int", attack: 7, save: 15 } } },
      cleric: { name: "Cleric", system: { spellcasting: { ability: "wis", attack: 6, save: 14 } } }
    },
    system: {
      attributes: { prof: 3 },
      abilities: { int: { mod: 2 }, wis: { mod: 3 } },
      spells: { spell1: { value: 2, max: 3 } }
    }
  };

  const block = await renderSpellcastingBlock(actor);
  const profiles = collectElements(
    block,
    element => element.tagName === "div" && element.classes.includes("spellcasting-enricher__profile")
  );
  assert.equal(profiles.length, 2);
  const output = collectElements(block, element => element.tagName === "strong")
    .map(element => element.textContent);
  assert.ok(!output.includes("Spellcasting."));
  assert.ok(!output.includes("Innate Spellcasting."));
  const allText = node => {
    if (node?.nodeType === "text") return node.textContent;
    return (node?.textContent ?? "") + (node?.children ?? []).map(allText).join("");
  };
  const renderedText = allText(block);
  assert.equal((renderedText.match(/The Multiclass Mage casts one of the following spells/g) ?? []).length, 2);
  assert.equal((renderedText.match(/spell save DC/g) ?? []).length, 2);
  assert.match(renderedText, /Shield/);
  assert.match(renderedText, /Detect Magic/);
  assert.equal((renderedText.match(/2\/3 slots/g) ?? []).length, 2);
});


test("uses the prepared ability attack value for a spell-specific ability override", () => {
  const actor = {
    system: {
      attributes: { prof: 3 },
      abilities: { cha: { mod: 4, attack: { bonus: 2, value: 11 }, dc: 16 } }
    }
  };
  const profile = getSpellcastingProfile(actor, {
    system: { ability: "cha", method: "spell" }
  });
  assert.equal(profile.attack, 11);
  assert.equal(profile.saveDC, 16);
});


test("omits malformed or empty prepared spell slot data", () => {
  assert.equal(getSlotLabel({ system: { spells: { spell2: { value: 0, max: 0 } } } }, 2, "spell"), "");
  assert.equal(getSlotLabel({ system: { spells: { spell2: { value: "unknown", max: 2 } } } }, 2, "spell"), "");
  assert.equal(getSlotLabel({ system: { spells: { spell2: { value: 1, max: "unknown" } } } }, 2, "spell"), "");
});


test("combined format puts innate at-will spells in Cantrips and appends limited-use counts", async () => {
  const makeSpell = (name, level, method, uses = {}, labels = []) => ({type: "spell", name, uuid: "Actor.a.Item." + name, system: {level, method, classIdentifier: "wizard", uses, activities: labels.map(label => ({name: label, uses: {label}}))}});
  const actor = {name: "Archmage", items: [makeSpell("Detect Magic", 1, "innate"), makeSpell("Disguise Self", 1, "atwill"), makeSpell("Fire Bolt", 0, "spell"), makeSpell("Identify", 1, "spell"), makeSpell("Fly", 3, "innate", {label: "2/Day Each", max: 2}, ["level 7 version"])], spellcastingClasses: {wizard: {name: "Wizard", system: {spellcasting: {ability: "int", attack: 9, save: 17}}}}, system: {attributes: {prof: 4}, abilities: {int: {mod: 5}}, spells: {spell1: {value: 4, max: 4}}}};
  const block = await renderSpellcastingBlock(actor);
  const textOf = node => node?.nodeType === "text" ? node.textContent : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  const lines = collectElements(block, element => element.tagName === "p").map(textOf);
  assert.equal(lines[0], "The Archmage casts one of the following spells, using Intelligence as the spellcasting ability (spell save DC 17, +9 to hit):");
  assert.ok(lines.some(line => line.startsWith("Cantrips (at will):") && line.includes("Detect Magic") && line.includes("Disguise Self")));
  assert.ok(lines.some(line => line.startsWith("1st level (4/4 slots):") && line.includes("Identify")));
  assert.ok(lines.some(line => line.startsWith("2/Day Each:") && line.includes("Fly (level 7 version)(2)")));
  assert.ok(!lines.some(line => /Innate Spellcasting|At-Will Spellcasting/.test(line)));
});

test("innate-only spells use frequency groups without separate headings", async () => {
  const actor = {name: "Archmage", items: [{type: "spell", name: "Detect Magic", uuid: "Actor.a.Item.dm", system: {level: 1, method: "innate", uses: {}, activities: []}}, {type: "spell", name: "Fly", uuid: "Actor.a.Item.fly", system: {level: 3, method: "innate", uses: {label: "2/Day Each", max: 2}, activities: []}}], system: {attributes: {prof: 4}, abilities: {int: {mod: 5}}, spells: {}}};
  const block = await renderSpellcastingBlock(actor);
  const textOf = node => node?.nodeType === "text" ? node.textContent : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  const lines = collectElements(block, element => element.tagName === "p").map(textOf);
  assert.ok(lines.includes("At Will: Detect Magic"));
  assert.ok(lines.includes("2/Day Each: Fly(2)"));
  assert.ok(!lines.some(line => /Cantrips|Innate Spellcasting/.test(line)));
});


test("reads limited-use labels from Cast activities on other Actor items", async () => {
  const spell = { type: "spell", name: "Fireball", uuid: "Actor.lysanthir.Item.fireball", system: { level: 3, method: "spell", uses: {}, activities: [] } };
  const castActivity = { type: "cast", spell: { uuid: spell.uuid }, uses: { max: 2, value: 2, label: "2/Day" } };
  const feature = { type: "feat", name: "Innate Spellcasting", system: { activities: new Map([["cast1", castActivity]]) } };
  const actor = { items: [spell, feature] };
  assert.deepEqual(getSpellUsesLabels(spell, actor), ["2/Day"]);
  const block = await renderSpellcastingBlock({ ...actor, name: "Lysanthir bry'Vaerias", spellcastingAbility: "cha", system: { attributes: { prof: 6 }, abilities: { cha: { mod: 5 } }, spells: {} } });
  const textOf = node => node?.nodeType === "text" ? node.textContent : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  assert.ok(textOf(block).includes("2/Day: Fireball (2)"));
});

test("reads activity labels from Map values rather than Map entry tuples", () => {
  const spell = { system: { uses: {}, activities: new Map([["activity1", { uses: { label: "1/Day" } }], ["activity2", { uses: { label: "Recharge 5–6" } }]]) } };
  assert.deepEqual(getSpellUsesLabels(spell), ["1/Day", "Recharge 5–6"]);
});
test("groups linked Cast activity spells by frequency and shows remaining castings", async () => {
  const makeSpell = (name, level) => ({
    type: "spell",
    name,
    uuid: `Actor.test.Item.${name.toLowerCase().replaceAll(" ", "-")}`,
    system: { level, method: "spell", uses: { max: "", spent: 0, recovery: [] }, activities: [] }
  });
  const charm = makeSpell("Charm Person", 1);
  const command = makeSpell("Command", 1);
  const dominate = makeSpell("Dominate Person", 5);
  const cast = (spell, uses, level) => ({
    type: "cast",
    spell: { uuid: spell.uuid, ...(level == null ? {} : { level }) },
    uses
  });
  const feature = {
    type: "feat",
    name: "Spellcasting",
    system: {
      activities: new Map([
        ["charm", cast(charm, { spent: 0, recovery: [] })],
        ["command", cast(command, { spent: 0, max: "3", recovery: [] }, 1)],
        ["dominate", cast(dominate, { spent: 0, max: "1", recovery: [] }, 5)]
      ])
    }
  };
  const actor = {
    name: "Test",
    items: [charm, command, dominate, feature],
    system: {
      attributes: { prof: 2 },
      abilities: { int: { mod: 0 } },
      spells: {}
    }
  };
  const block = await renderSpellcastingBlock(actor);
  const textOf = node => node?.nodeType === "text"
    ? node.textContent
    : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  const lines = collectElements(block, element => element.tagName === "p").map(textOf);
  assert.ok(lines.includes("At-Will: Charm Person"));
  assert.ok(lines.includes("3/Day: Command (3)"));
  assert.ok(lines.includes("1/Day: Dominate Person (1)"));
  assert.ok(!lines.some(line => /1st level|5th level/.test(line)));
});

test("calculates remaining activity castings after uses have been spent", async () => {
  const spell = { type: "spell", name: "Command", uuid: "Actor.test.Item.command", system: { level: 1, method: "spell", uses: {}, activities: [] } };
  const feature = { type: "feat", system: { activities: new Map([["command", {
    type: "cast",
    spell: { uuid: spell.uuid, level: 1 },
    uses: { max: "3", spent: 2, recovery: [{ period: "day", type: "recoverAll" }] }
  }]]) } };
  const actor = { name: "Test", items: [spell, feature], system: { attributes: { prof: 2 }, abilities: { int: { mod: 0 } }, spells: {} } };
  const block = await renderSpellcastingBlock(actor);
  const textOf = node => node?.nodeType === "text" ? node.textContent : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  assert.ok(textOf(block).includes("3/Day: Command (1)"));
});


test("matches imported spell Items through dnd5e cachedFor when Cast UUIDs still reference the source Actor", async () => {
  const featureId = "7oZE1ULKKG7iV0tD";
  const charmActivityId = "6bPUhSbPvk3g49no";
  const commandActivityId = "KoDDQpxc6ZGY8MBG";
  const dominateActivityId = "LpoZOareCTtJp1rF";
  const makeSpell = (name, id, level, activityId) => ({
    type: "spell",
    name,
    id,
    uuid: `Actor.imported.Item.${id}`,
    flags: { dnd5e: { cachedFor: `.Item.${featureId}.Activity.${activityId}` } },
    system: { level, method: "spell", uses: {}, activities: [] }
  });
  const charm = makeSpell("Charm Person", "charm", 1, charmActivityId);
  const command = makeSpell("Command", "command", 1, commandActivityId);
  const dominate = makeSpell("Dominate Person", "dominate", 5, dominateActivityId);
  const cast = (id, sourceSpellId, uses, level) => ({
    id,
    type: "cast",
    spell: { uuid: `Actor.originalSource.Item.${sourceSpellId}`, ...(level == null ? {} : { level }) },
    uses
  });
  const feature = {
    type: "feat",
    id: featureId,
    system: {
      activities: new Map([
        [charmActivityId, cast(charmActivityId, "sourceCharm", { spent: 0, recovery: [] })],
        [commandActivityId, cast(commandActivityId, "sourceCommand", { spent: 0, max: "3", recovery: [] }, 1)],
        [dominateActivityId, cast(dominateActivityId, "sourceDominate", { spent: 0, max: "1", recovery: [] }, 5)]
      ])
    }
  };
  const actor = {
    name: "Test",
    items: [charm, command, dominate, feature],
    system: { attributes: { prof: 2 }, abilities: { int: { mod: 0 } }, spells: {} }
  };
  const block = await renderSpellcastingBlock(actor);
  const textOf = node => node?.nodeType === "text"
    ? node.textContent
    : (node?.textContent ?? "") + (node?.children ?? []).map(textOf).join("");
  const lines = collectElements(block, element => element.tagName === "p").map(textOf);
  assert.ok(lines.includes("At-Will: Charm Person"));
  assert.ok(lines.includes("3/Day: Command (3)"));
  assert.ok(lines.includes("1/Day: Dominate Person (1)"));
  assert.ok(!lines.some(line => /1st level|5th level/.test(line)));
});


test("creates a native Item link targeting the Actor spellbook Item, not its parent Cast activity", async () => {
  TextEditor.requestedLinks = [];
  const spell = {type:"spell",name:"Command",uuid:"Actor.nyUlZD97z4JLT9I0.Item.lJQczjBiQalLdp6C",flags:{dnd5e:{cachedFor:"Actor.source.Item.7oZE1ULKKG7iV0tD.Activity.KoDDQpxc6ZGY8MBG"}},system:{level:1,method:"spell",activities:[]}};
  const activity = {id:"KoDDQpxc6ZGY8MBG",type:"cast",spell:{uuid:"Actor.source.Item.command"},uses:{max:"3"}};
  const feature = {type:"feat",id:"7oZE1ULKKG7iV0tD",uuid:"Actor.nyUlZD97z4JLT9I0.Item.7oZE1ULKKG7iV0tD",system:{activities:new Map([[activity.id,activity]])}};
  const actor = {name:"Test",uuid:"Actor.nyUlZD97z4JLT9I0",items:[spell,feature],system:{attributes:{prof:2},abilities:{int:{mod:0}},spells:{}}};
  const block = await renderSpellcastingBlock(actor);
  assert.equal(TextEditor.requestedLinks[0].content,"[[/item Actor.nyUlZD97z4JLT9I0.Item.lJQczjBiQalLdp6C]]{Command}");
  const link = collectElements(block, element => element.tagName === "a")[0];
  assert.equal(link.dataset.uuid,spell.uuid);
  assert.equal(link.textContent,"Command");
});

test("creates a native Item link when no linked Cast activity exists", async () => {
  TextEditor.requestedLinks = [];
  const spell = {type:"spell",name:"Fireball",uuid:"Actor.nyUlZD97z4JLT9I0.Item.fireball",system:{level:3,method:"spell",activities:[]}};
  const actor = {name:"Test",uuid:"Actor.nyUlZD97z4JLT9I0",items:[spell],system:{attributes:{prof:2},abilities:{int:{mod:0}},spells:{}}};
  const block = await renderSpellcastingBlock(actor);
  assert.equal(TextEditor.requestedLinks[0].content,"[[/item Actor.nyUlZD97z4JLT9I0.Item.fireball]]{Fireball}");
  const link = collectElements(block, element => element.tagName === "a")[0];
  assert.equal(link.dataset.uuid,spell.uuid);
});
