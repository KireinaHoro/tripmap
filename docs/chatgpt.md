# Preparing a public trip archive with ChatGPT

Keep private evidence outside the site checkout. Provide ChatGPT with
the [archive contract](archive-v2.md), your trip ID, local dates, time
zone, preferred language, and the relevant recordings and itinerary.
Attach the contract directly if the chat cannot read GitHub links.

The default publication policy includes precise walking tracks and
accommodation endpoints. Specify any exclusions before export. For a
revision, attach the last public ZIP and identify the corrections by
journey or leg ID. Existing article anchors depend on those IDs.

## Export prompt

> Follow the attached Tripmap public archive v2 contract. Generate a
> downloadable ZIP for the trip described here. Preserve existing IDs and
> use short, readable journey IDs for new journeys. Reconcile the recordings
> and transport evidence into one ordered timeline. Distinguish transfers
> from through services and explicitly record gaps. Keep uncertain routes
> marked as inferred or unknown. Reuse line IDs on later rides. Put known
> train names in each applicable leg’s service field. Preserve
> line codes, operator abbreviations, colours and source URLs. Distinguish
> published colour values from samples taken from a map. Leave geometry null if you cannot verify
> the route and its redistribution terms. Never invent connecting lines.
> Reopen the ZIP and check all references. In the chat, list journey IDs
> by date, changes to previous IDs, unresolved details, source credits and
> any omissions. Keep this report outside the archive.

## Review before publication

1. Check the file list, dates, endpoints, gaps and credits. Inspect the raw
   JSON for private details. Passing validation cannot establish consent,
   route accuracy or redistribution rights.
2. Put the public ZIP in the site's `tripmap-data/` directory. With Tripmap
   installed, run the following from the site root, substituting the trip ID.

   ```sh
   python -c 'from tripmap import load_trip; load_trip("kansai-2026")'
   ```

3. Build the site and use the picker to inspect each day. Check existing
   [section anchors](articles.md) after any edit to order or identifiers.
   For Japanese railways, review [MLIT matches and overrides](integration.md#japan-railway-provider).
4. Commit the reviewed data in the site repository. Keep tickets, private
   reconstruction notes and source GPX files out of both repositories.
