import { readFileSync, writeFileSync } from "node:fs";
import { isMap, isSeq, parseDocument, type Document, type YAMLSeq } from "yaml";
import { ConfigError, detectFormat, type ConfigFormat } from "./loader";
import type { TriggerConfig } from "./schema";

/**
 * Targeted writes back to `triggers.yaml` (docs/ROADMAP.md §8: `upsert_trigger` / `delete_trigger`).
 *
 * The edits are **surgical**: the YAML is parsed to a `Document`, only the matching entry in
 * the top-level `triggers:` sequence is replaced/removed, and every other node — including
 * comments and formatting on the rest of the file — is written back untouched.
 */

export interface ConfigWriteOptions {
  /** Override format detection (defaults to the file extension / "yaml"). */
  format?: ConfigFormat;
}

function readText(configPath: string): string {
  try {
    return readFileSync(configPath, "utf8");
  } catch (error) {
    throw new ConfigError(`Unable to read config at ${configPath}: ${(error as Error).message}`);
  }
}

function writeText(configPath: string, text: string): void {
  try {
    writeFileSync(configPath, text, "utf8");
  } catch (error) {
    throw new ConfigError(`Unable to write config at ${configPath}: ${(error as Error).message}`);
  }
}

/** The `triggers:` sequence node, created in place when the document does not have one yet. */
function triggersSequence(doc: Document): YAMLSeq {
  const existing = doc.contents !== null && isMap(doc.contents)
    ? doc.contents.get("triggers", true)
    : undefined;
  if (isSeq(existing)) return existing;

  const created = doc.createNode([]) as YAMLSeq;
  doc.set("triggers", created);
  return created;
}

function triggerNameAt(seq: YAMLSeq, index: number): string | undefined {
  const item = seq.items[index];
  if (item === undefined || !isMap(item)) return undefined;
  const name = item.get("name", true);
  return name !== undefined && typeof name === "object" && "value" in name
    ? String((name as { value: unknown }).value)
    : undefined;
}

/** Insert or replace a trigger (matched on `name`), preserving the rest of the document. */
export function upsertTriggerInFile(
  configPath: string,
  trigger: TriggerConfig,
  options: ConfigWriteOptions = {},
): void {
  const format = options.format ?? detectFormat(configPath);

  if (format === "json") {
    const parsed = JSON.parse(readText(configPath)) as Record<string, unknown>;
    const triggers = Array.isArray(parsed.triggers) ? [...parsed.triggers] : [];
    const index = triggers.findIndex(
      (entry) => isRecord(entry) && entry.name === trigger.name,
    );
    if (index >= 0) triggers[index] = trigger;
    else triggers.push(trigger);
    parsed.triggers = triggers;
    writeText(configPath, `${JSON.stringify(parsed, null, 2)}\n`);
    return;
  }

  const doc = parseDocument(readText(configPath));
  if (doc.errors.length > 0) {
    throw new ConfigError(`Failed to parse config: ${doc.errors.map((issue) => issue.message).join("; ")}`);
  }

  const seq = triggersSequence(doc);
  let index = -1;
  for (let i = 0; i < seq.items.length; i += 1) {
    if (triggerNameAt(seq, i) === trigger.name) {
      index = i;
      break;
    }
  }

  const node = doc.createNode(trigger);
  if (index >= 0) seq.set(index, node);
  else seq.add(node);

  writeText(configPath, doc.toString());
}

/** Remove a trigger by `name`. Returns true when an entry was actually deleted. */
export function deleteTriggerInFile(
  configPath: string,
  name: string,
  options: ConfigWriteOptions = {},
): boolean {
  const format = options.format ?? detectFormat(configPath);

  if (format === "json") {
    const parsed = JSON.parse(readText(configPath)) as Record<string, unknown>;
    const triggers = Array.isArray(parsed.triggers) ? parsed.triggers : [];
    const next = triggers.filter((entry) => !(isRecord(entry) && entry.name === name));
    if (next.length === triggers.length) return false;
    parsed.triggers = next;
    writeText(configPath, `${JSON.stringify(parsed, null, 2)}\n`);
    return true;
  }

  const doc = parseDocument(readText(configPath));
  if (doc.errors.length > 0) {
    throw new ConfigError(`Failed to parse config: ${doc.errors.map((issue) => issue.message).join("; ")}`);
  }

  const existing = doc.contents !== null && isMap(doc.contents)
    ? doc.contents.get("triggers", true)
    : undefined;
  if (!isSeq(existing)) return false;

  for (let i = 0; i < existing.items.length; i += 1) {
    if (triggerNameAt(existing, i) === name) {
      existing.delete(i);
      writeText(configPath, doc.toString());
      return true;
    }
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
