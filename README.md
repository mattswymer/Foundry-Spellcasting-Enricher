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
- Reads linked Cast activities on Actor features and other items, grouping activity-based spells by their configured use frequency and showing remaining castings (maximum minus spent uses). Cast activities without a usage pool and without a configured spell level are treated as at-will. Imported spells are matched through dnd5e's relative `flags.dnd5e.cachedFor` reference when their Cast activity UUID still points to the source Actor.
- Uses one consistent statblock format: an introductory sentence with the Actor's name and spellcasting statistics; slot-based spells grouped by level with remaining/maximum slot counts; innate-only spells grouped by frequency. When an Actor has both, innate at-will spells are included with Cantrips and limited-use innate spells appear in frequency groups after the slot-based spells. Limited-use Cast activities on other Actor items are matched to their referenced spell Items.
- Displays dnd5e's own limited-use statblock labels for spells, such as `1/Day` or `Recharge 5–6`, when those labels are defined on the spell Item.
- Spell names are rendered as native dnd5e `[[/item UUID]]{Name}` links targeting the Actor's actual Spell Item (including cached spell Items created for Cast activities). This matches the Actor spellbook's Item-use path so Foundry can select the usable spell activity and run its normal configuration and consumption workflow.
- Uses spell-specific or class-specific spellcasting abilities when available.
- Displays the ability, dnd5e's prepared class spell attack modifier and save DC when available, and the prepared ability-specific attack value for spell-specific ability overrides.
- Displays remaining and maximum slots for the matching spell level, labels slots consistently (for example, `2/3 slots`). Shared pools are printed only once even when multiple class profiles use them. Innate and at-will spells do not incorrectly show slot counts.
- Rebuilds from current Actor data whenever Foundry enriches the description again.

## Known limitations

- Spell Item-level and activity-level limited-use labels are rendered from their usage data. Linked Cast activities are matched to their referenced Spell Items by UUID; remaining activity uses are shown beside the spell. If an activity usage pool has no explicit recovery period, the statblock uses a daily frequency by convention.
- Spell attack bonuses use dnd5e's prepared attack-activity labels when available, including applicable roll modifications. If a spell has no attack activity label, the enricher uses dnd5e's prepared ability attack value when available, falling back to proficiency plus the relevant ability modifier and applicable prepared bonuses.
- Spell slots are read from the Actor's prepared slot data. Pact slots are shown separately; ordinary shared multiclass slot pools are shown once rather than repeated under each class, and are not attributed to individual classes.
- Initial live testing has been completed in Foundry VTT 14.369 with dnd5e 6.1.2. Automated Node regression tests are included and run through GitHub Actions.

## Compatibility target

- Foundry VTT 14
- dnd5e 6.0.6 or later

The enricher callback and context handling follow the Foundry V14 TextEditor API. The dnd5e class and spell data paths were checked against the `release-6.0.6` source, and the module has also been exercised in a live dnd5e 6.1.2 world.

This is an early development build.
