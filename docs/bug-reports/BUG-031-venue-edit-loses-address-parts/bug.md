# BUG-031 · Editing a venue can save its address without the barangay or city

> **Status:** Fixed · **Severity:** Medium · **Reported:** 2026-11-30 · **Reported by:** QA review round 2 (Claude)
> **Fix checklist:** [fix.md](fix.md)

## Summary

The venue form rebuilds the address text from the picked region / city / barangay labels on every save, but the barangay list loads lazily (a 6.6 MB file); saving before it has loaded — or after it failed — stores the address with that part missing.

## Where

- **Page / screen / endpoint:** Admin → Setup → Venues → Edit · `PUT /admin/venues/:venueId`
- **Account / role:** staff with Venues write
- **Environment:** slow connections

## Steps to reproduce

1. Edit a venue that has region, city and barangay set.
2. Toggle an amenity and Save before the barangay list has loaded (throttle the network).

## Expected

The saved address keeps its barangay and city.

## Actual

The address is saved without them.

## Root cause

Confirmed in code (not yet reproduced on a throttled connection).
[VenueFormDrawer.jsx:181-196](../../../front/src/pages/Admin/Setup/Venues/components/VenueFormDrawer.jsx#L181) (and `:304`, `:856`)
builds the address from list labels; Save isn't disabled while the barangay list loads, so its label
is `""`; the API stores what it's sent. Found in QA round 2 (Admin).

## Resolution

Confirmed in code: the address is rebuilt from the lists' labels, which are empty while a list loads. Save is disabled while the region / barangay lists load, and a level still without its label keeps the address already saved (`VenueFormDrawer.jsx`). Not tried on a throttled connection.
