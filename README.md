# Spellcasting Enricher

A Foundry VTT module that generates a Monster Manual-style spellcasting block from an Actor's spell Items.

## Enricher syntax

Inside an Actor description:

```text
[[/spellcasting]]
```

Inside a Journal Entry or another document:

```text
[[/spellcasting @Actor.UUID]]
```

The implicit form uses the Actor supplied by Foundry's enrichment context. The explicit form resolves an Actor UUID (with or without the leading `@`).

## Current functionality

- Reads spell Items directly from the Actor.
- Groups spells by spell level and creates clickable Foundry Item links.
- Uses spell-specific or class-specific spellcasting abilities when available.
- Displays the ability, spell attack modifier, and spell save DC.
- Displays the Actor's maximum slot count for each spell level.
- Rebuilds from current Actor data whenever Foundry enriches the description again.

## Known limitations

- Innate spellcasting and per-spell limited-use frequencies are not yet rendered.
- Spell attack bonuses from global or action-specific roll bonuses are not yet included. The displayed attack modifier is proficiency plus the relevant ability modifier.
- Spell slots are shown from the Actor's shared slot data; separate pact-magic or class-specific slot pools are not yet distinguished.
- The module has not yet been tested in a live Foundry client.

## Compatibility target

- Foundry VTT 14
- dnd5e 6.0.6 or later

This is an early development build, not a release-ready installation.