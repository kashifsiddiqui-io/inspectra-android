-- Run once in the Supabase SQL editor after 0001_prahari_core.sql.
-- Allows verified community members to share PDF, Word, Excel and text documents.
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'audio/mpeg'
]
where id = 'evidence';
