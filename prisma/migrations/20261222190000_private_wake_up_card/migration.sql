-- One card was saved public by mistake on 2026-12-22 (create_custom_bar defaulted to public).
-- BARs are private by default. Data only; no schema change.
UPDATE "custom_bars" SET "visibility" = 'private' WHERE "id" = 'cmxz1x1mw04v89o99gic1luc9' AND "visibility" = 'public';
