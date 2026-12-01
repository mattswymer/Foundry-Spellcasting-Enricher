import test from "node:test";
import assert from "node:assert/strict";

globalThis.Hooks = { once() {} };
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
  ordinal,
  resolveActor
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
  assert.deepEqual(getSpellUsesLabels(spell), ["1/Day", "Blast: Recharge 5–6", "Ward: 1/Day"]);
  assert.equal(getSpellUsesLabel(spell), "1/Day; Blast: Recharge 5–6; Ward: 1/Day");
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

test("shows pact slots only at the pact slot level", () => {
  const actor = {
    system: {
      spells: {
        pact: { value: 2, max: 2, level: 3, type: "pact" }
      }
    }
  };
  assert.equal(getSlotLabel(actor, 3, "pact"), " (2/2 pact slots)");
  assert.equal(getSlotLabel(actor, 2, "pact"), "");
});

test("uses distinct headings for innate, at-will, pact, and ritual methods", () => {
  assert.equal(getSpellcastingHeading("innate"), "Innate Spellcasting.");
  assert.equal(getSpellcastingHeading("atwill"), "At-Will Spellcasting.");
  assert.equal(getSpellcastingHeading("pact"), "Pact Magic.");
  assert.equal(getSpellcastingHeading("ritual"), "Ritual Spellcasting.");
  assert.equal(getSpellcastingHeading("spell"), "Spellcasting.");
});
