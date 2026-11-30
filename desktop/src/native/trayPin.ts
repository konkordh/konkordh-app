import { execFile } from "node:child_process";

import { type IconEntry, pinDecision } from "./trayPinLogic";

/**
 * Konkord: see trayPinLogic.ts. Reads and writes the person's own list of
 * notification icons through PowerShell (its output in UTF-8: `reg.exe`
 * garbles paths with accents).
 */

const LIST = "HKCU:\\Control Panel\\NotifyIconSettings";
/** Windows lists a new icon a moment after it first shows */
const TRIES = 6;
const WAIT_MS = 2000;

function powershell(script: string) {
  return new Promise<string>((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

async function readEntries(): Promise<IconEntry[]> {
  const out = await powershell(
    `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ` +
      `@(Get-ChildItem '${LIST}' -ErrorAction SilentlyContinue | ForEach-Object { ` +
      `$p = Get-ItemProperty $_.PSPath; ` +
      `[pscustomobject]@{ id = $_.PSChildName; path = $p.ExecutablePath; promoted = $p.IsPromoted } }) ` +
      `| ConvertTo-Json -Compress`,
  );
  const parsed: unknown = JSON.parse(out.trim() || "[]");
  return (Array.isArray(parsed) ? parsed : [parsed]) as IconEntry[];
}

async function pin(id: string) {
  // the key's name comes from the registry: digits only, or nothing is written
  if (!/^\d+$/.test(id)) return false;
  await powershell(
    `Set-ItemProperty -Path '${LIST}\\${id}' -Name IsPromoted -Value 1 -Type DWord`,
  );
  return true;
}

/**
 * After an update, shows the icon where the version before had it.
 * @param recreate Takes the icon out and puts it back: Windows reads the
 * choice when an icon is added
 */
export async function keepTrayPinned(recreate: () => void) {
  if (process.platform !== "win32") return;
  try {
    for (let i = 0; i < TRIES; i++) {
      const decision = pinDecision(process.execPath, await readEntries());
      if (decision.action === "none") return;
      if (decision.action === "pin") {
        if (await pin(decision.id)) recreate();
        return;
      }
      await new Promise((done) => setTimeout(done, WAIT_MS));
    }
  } catch (error) {
    // the icon stays among the hidden ones, as before
    console.error("tray pin", error);
  }
}
