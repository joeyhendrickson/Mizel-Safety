-- Add SEO fields to blog_posts table if they don't exist
-- This migration adds focus_keyword and other SEO-related fields

-- Add focus_keyword column (single primary keyword)
ALTER TABLE blog_posts 
  ADD COLUMN IF NOT EXISTS focus_keyword VARCHAR(100);

-- Add seo_meta_robots column (for index/noindex, follow/nofollow)
ALTER TABLE blog_posts 
  ADD COLUMN IF NOT EXISTS seo_meta_robots VARCHAR(50) DEFAULT 'index, follow';

-- Add canonical_url column (for duplicate content prevention)
ALTER TABLE blog_posts 
  ADD COLUMN IF NOT EXISTS canonical_url VARCHAR(500);

-- Note: seo_title, seo_description, and seo_keywords already exist in the schema
-- This migration only adds the new fields that were missing
