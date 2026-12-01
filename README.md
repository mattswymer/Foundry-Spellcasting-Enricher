# Spellcasting Enricher

A Foundry VTT module that generates a Monster Manual-style spellcasting block from an Actor's spell Items.

## Installation and updates

Install the module in Foundry VTT or The Forge using this custom manifest URL:

```text
https://raw.githubusercontent.com/mattswymer/Foundry-Spellcasting-Enricher/main/module.json
```

The manifest URL stays the same as new versions are published. Use Foundry's module update check to receive the latest package.

## Enricher syntax

Inside an Actor description:

```text
[[/spellcasting]]
```

Inside a Journal Entry or another document:

```text
[[/spellcasting @Actor.UUID]]
```

The implicit form uses the Actor supplied by Foundry's enrichment context. The explicit form resolves an Actor UUID (with or without the leading `@`). A non-Actor UUID is rejected.

## Current functionality

- Reads spell Items directly from the Actor.
- Groups ordinary spellcasting and pact magic by spell level; groups innate and at-will spells by frequency (At Will, 1/Day, Recharge, etc.) regardless of spell level. Spellcasting ability, save DC, and attack details appear once per class/ability profile.
- Gives innate, at-will, pact-magic, and ritual spellcasting distinct headings.
- Displays dnd5e's own limited-use statblock labels for spells, such as `1/Day` or `Recharge 5–6`, when those labels are defined on the spell Item.
- Creates clickable Foundry Item links for each spell.
- Uses spell-specific or class-specific spellcasting abilities when available.
- Displays the ability, dnd5e's prepared class spell attack modifier and save DC when available, and the prepared ability-specific attack value for spell-specific ability overrides.
- Displays remaining and maximum slots for the matching spell level, labels ordinary multiclass slots as shared (for example, `2/3 shared slots`), and distinguishes pact slots (for example, `2/2 pact slots`). Shared pools are printed only once even when multiple class profiles use them. Innate and at-will spells do not incorrectly show slot counts.
- Rebuilds from current Actor data whenever Foundry enriches the description again.

## Known limitations

- Spell Item-level and activity-level limited-use labels are rendered when dnd5e prepares a statblock label. Activity-level labels include the activity name when available.
- Spell attack bonuses use dnd5e's prepared attack-activity labels when available, including applicable roll modifications. If a spell has no attack activity label, the enricher uses dnd5e's prepared ability attack value when available, falling back to proficiency plus the relevant ability modifier and applicable prepared bonuses.
- Spell slots are read from the Actor's prepared slot data. Pact slots are shown separately; ordinary shared multiclass slot pools are shown once rather than repeated under each class, and are not attributed to individual classes.
- Initial live testing has been completed in Foundry VTT 14.369 with dnd5e 6.1.2. Automated Node regression tests are included and run through GitHub Actions.

## Compatibility target

- Foundry VTT 14
- dnd5e 6.0.6 or later

The enricher callback and context handling follow the Foundry V14 TextEditor API. The dnd5e class and spell data paths were checked against the `release-6.0.6` source, and the module has also been exercised in a live dnd5e 6.1.2 world.

This is an early development build, not a release-ready installation.
