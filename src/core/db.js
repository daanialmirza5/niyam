// Persistence (Repository pattern). SQLite (node:sqlite) for the self-hosted
// edition; the repositories are the only code that knows SQL, so a Postgres
// adapter can replace this file without touching the domain.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, pass_hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, source_type TEXT NOT NULL, source TEXT NOT NULL,
      workspace TEXT NOT NULL, managed INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS scans (
      id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      started_at TEXT NOT NULL, finished_at TEXT, score INTEGER, result_json TEXT, actor TEXT);
    CREATE TABLE IF NOT EXISTS finding_state (
      project_id INTEGER NOT NULL, fingerprint TEXT NOT NULL, status TEXT NOT NULL, note TEXT, actor TEXT, at TEXT NOT NULL,
      PRIMARY KEY (project_id, fingerprint));
    CREATE TABLE IF NOT EXISTS ledger (
      seq INTEGER PRIMARY KEY, ts TEXT NOT NULL, actor TEXT NOT NULL, type TEXT NOT NULL,
      payload TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY, project_id INTEGER, state TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
  `);
  return db;
}

export class Repos {
  constructor(db) { this.db = db; }
  // users
  userByEmail(email) { return this.db.prepare('SELECT * FROM users WHERE email = ?').get(email); }
  userById(id) { return this.db.prepare('SELECT id, email, name, role FROM users WHERE id = ?').get(id); }
  upsertUser(u) {
    this.db.prepare(`INSERT INTO users (email, name, role, pass_hash) VALUES (?, ?, ?, ?)
      ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role, pass_hash = excluded.pass_hash`).run(u.email, u.name, u.role, u.pass_hash);
  }
  // projects
  projects() { return this.db.prepare('SELECT * FROM projects ORDER BY id').all(); }
  project(id) { return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id); }
  addProject(p) {
    const r = this.db.prepare('INSERT INTO projects (name, source_type, source, workspace, managed, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(p.name, p.source_type, p.source, p.workspace, p.managed ? 1 : 0, new Date().toISOString());
    return this.project(Number(r.lastInsertRowid));
  }
  deleteProject(id) { this.db.prepare('DELETE FROM projects WHERE id = ?').run(id); this.db.prepare('DELETE FROM finding_state WHERE project_id = ?').run(id); }
  // scans
  startScan(projectId, actor) {
    const r = this.db.prepare('INSERT INTO scans (project_id, started_at, actor) VALUES (?, ?, ?)').run(projectId, new Date().toISOString(), actor);
    return Number(r.lastInsertRowid);
  }
  finishScan(id, score, result) {
    this.db.prepare('UPDATE scans SET finished_at = ?, score = ?, result_json = ? WHERE id = ?').run(new Date().toISOString(), score, JSON.stringify(result), id);
  }
  latestScan(projectId) {
    const r = this.db.prepare('SELECT * FROM scans WHERE project_id = ? AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1').get(projectId);
    return r ? { ...r, result: JSON.parse(r.result_json) } : null;
  }
  scanHistory(projectId) {
    return this.db.prepare('SELECT id, started_at, finished_at, score, actor FROM scans WHERE project_id = ? AND finished_at IS NOT NULL ORDER BY id').all(projectId);
  }
  // finding state (accepted risk / resolved with evidence) carried across scans by fingerprint
  findingStates(projectId) {
    return new Map(this.db.prepare('SELECT * FROM finding_state WHERE project_id = ?').all(projectId).map(r => [r.fingerprint, r]));
  }
  setFindingState(projectId, fingerprint, status, note, actor) {
    this.db.prepare(`INSERT INTO finding_state (project_id, fingerprint, status, note, actor, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, fingerprint) DO UPDATE SET status = excluded.status, note = excluded.note, actor = excluded.actor, at = excluded.at`)
      .run(projectId, fingerprint, status, note, actor, new Date().toISOString());
  }
  clearFindingStates(projectId) { this.db.prepare('DELETE FROM finding_state WHERE project_id = ?').run(projectId); }
  // incidents
  incidents(projectId) { return this.db.prepare('SELECT * FROM incidents WHERE project_id = ? ORDER BY id DESC').all(projectId).map(r => ({ ...r, data: JSON.parse(r.data) })); }
  incident(id) { const r = this.db.prepare('SELECT * FROM incidents WHERE id = ?').get(id); return r ? { ...r, data: JSON.parse(r.data) } : null; }
  saveIncident(inc) {
    if (inc.id) { this.db.prepare('UPDATE incidents SET state = ?, data = ? WHERE id = ?').run(inc.state, JSON.stringify(inc.data), inc.id); return inc; }
    const r = this.db.prepare('INSERT INTO incidents (project_id, state, data, created_at) VALUES (?, ?, ?, ?)').run(inc.project_id, inc.state, JSON.stringify(inc.data), new Date().toISOString());
    return this.incident(Number(r.lastInsertRowid));
  }
}
