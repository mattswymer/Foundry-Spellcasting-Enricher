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

The explicit form accepts an Actor UUID. Both forms use the same renderer and read the Actor's current spell Items and spell-slot data whenever the content is enriched.

## Initial functionality

- Reads spell Items directly from the Actor.
- Groups spells by level.
- Displays spellcasting ability, spell attack bonus, and spell save DC.
- Displays available slot counts for leveled spells.
- Renders spell names as Foundry document links.

## Compatibility target

- Foundry VTT 14
- dnd5e 6.0.6

This is an early development build. Innate spellcasting frequencies, class-specific spellcasting details, bonus-aware spell attack/DC calculations, and in-client testing remain to be completed.
