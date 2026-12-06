CREATE TABLE IF NOT EXISTS excalidraw_library_submissions (
 pack_id TEXT NOT NULL,version TEXT NOT NULL,status TEXT NOT NULL,author_name TEXT NOT NULL,
 pull_request_url TEXT,install_url TEXT,pull_request TEXT,created_at INTEGER NOT NULL,PRIMARY KEY(pack_id,version));
CREATE TABLE IF NOT EXISTS excalidraw_library_pull_requests (url TEXT PRIMARY KEY,state TEXT,etag TEXT,checked_at INTEGER NOT NULL);
