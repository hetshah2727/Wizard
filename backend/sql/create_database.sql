-- Voice-to-Visual Agent: one-time PostgreSQL setup.
-- Run while connected as the "postgres" superuser (e.g. in DBeaver: SQL Editor > Execute script, Alt+X).
-- Tables are created automatically by the backend on first start.

-- 1) application login role
CREATE ROLE whisper WITH LOGIN PASSWORD 'CHANGE_ME_STRONG_PASSWORD';

-- 2) database owned by that role (owner gets full rights on its public schema in PG 15+)
CREATE DATABASE voice_visual OWNER whisper ENCODING 'UTF8' TEMPLATE template0;

