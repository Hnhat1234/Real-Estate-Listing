CREATE TYPE listing_type AS ENUM ('for_rent', 'for_sale', 'transfer');

ALTER TABLE listings
  ADD COLUMN listing_type listing_type NOT NULL DEFAULT 'for_sale';

CREATE INDEX listings_listing_type_idx ON listings (listing_type)
  WHERE status = 'published' AND deleted_at IS NULL;
