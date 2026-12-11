import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { interpolate, type InterpolateOptions } from "./interpolate";
import { ConfigSchema, type Config } from "./schema";

/** Parse → interpolate `${VAR}` → validate. Throws {@link ConfigError} on any failure. */
export type ConfigFormat = "yaml" | "json";

export class ConfigError extends Error {
  constructor(
    message: string,
    public readonly issues?: string[],
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

export interface LoadOptions extends InterpolateOptions {
  /** Override format detection (defaults to the file extension / "yaml"). */
  format?: ConfigFormat;
}

export function detectFormat(filePath: string): ConfigFormat {
  return filePath.toLowerCase().endsWith(".json") ? "json" : "yaml";
}

export function parseConfigText(text: string, format: ConfigFormat): unknown {
  try {
    return format === "json" ? JSON.parse(text) : parseYaml(text);
  } catch (error) {
    throw new ConfigError(`Failed to parse ${format} config: ${(error as Error).message}`);
  }
}

/** Validate (and interpolate `${VAR}` in) an already-parsed config value. */
export function resolveConfig(input: unknown, options: LoadOptions = {}): Config {
  const resolved = interpolate(input, options);

  const result = ConfigSchema.safeParse(resolved);
  if (!result.success) {
    throw new ConfigError(
      "Invalid configuration",
      result.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `${path}: ${issue.message}`;
      }),
    );
  }
  return result.data;
}

/** Load and validate config from a string (used by tests and embedders). */
export function loadConfigFromString(
  text: string,
  format: ConfigFormat = "yaml",
  options: LoadOptions = {},
): Config {
  return resolveConfig(parseConfigText(text, format), options);
}

/** Load and validate config from a file path (`.yaml`/`.yml`/`.json`). */
export function loadConfig(filePath: string, options: LoadOptions = {}): Config {
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    throw new ConfigError(`Unable to read config at ${filePath}: ${(error as Error).message}`);
  }
  return loadConfigFromString(text, options.format ?? detectFormat(filePath), options);
}
