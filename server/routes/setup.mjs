// Routes: the setup, Jira, the chat, lunch, Eden, Nectar and BambooHR.
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { CONFIG_FILE, inClaudeDir } from '../env.mjs';
import { chatReset, chatRoute } from '../chat.mjs';
import { chatPicRoute } from '../chat-pics.mjs';
import { carSetupChanged } from '../car/car.mjs';
import { folderCache, suggestRoots } from '../folders.mjs';
import { json, jsonBody, NEXT } from '../http.mjs';
import { jiraInfo, jiraReset, saveJiraToken } from '../jira.mjs';
import { edenRoute, edenSay, edenSetupChanged } from '../eden.mjs';
import { lunchRoute, lunchSetupChanged } from '../lunch.mjs';
import { musicSetupChanged } from '../music.mjs';
import { nectarRoute, nectarSetupChanged } from '../nectar.mjs';
import { claimFirst, claimWhy } from '../eden-auto.mjs';
import { bambooRoute, bambooSetupChanged } from '../bamboo.mjs';
import { tiesSoon } from '../prs/ties.mjs';
import {
  boardConfig,
  cleanSetup,
  configError,
  expandHome,
  reloadConfig,
  saveConfig,
  setSetup,
  setup,
  tildePath,
} from '../setup.mjs';
import { broadcast } from '../sse.mjs';

/** The setup and what hangs off it: the config, the first run's guess, Jira and its token, the chat, lunch, Eden, Nectar,
 *  BambooHR. */
export async function setupRoutes(req, res, url, path) {
  let match;

  if (req.method === 'GET' && path === '/api/config') return json(res, 200, boardConfig());
  if (req.method === 'GET' && path === '/api/config/suggest') return json(res, 200, { roots: suggestRoots() });
  if (req.method === 'GET' && path === '/api/jira') return json(res, 200, await jiraInfo());
  if (path === '/api/chat') return chatRoute(req, res, null, url); // the chat (2026-10-17): its own routes
  if (path === '/api/chat/pic' || path === '/api/chat/upload') return chatPicRoute(req, res, url, path); // its pictures (2026-11-25): fetched for the page, yours uploaded
  if ((match = path.match(/^\/api\/chat\/(\w+)$/))) return chatRoute(req, res, match[1], url);
  if (path === '/api/lunch') return lunchRoute(req, res); // lunch (2026-10-18)
  if (path === '/api/eden' || path.startsWith('/api/eden/')) return edenRoute(req, res, url, path); // your desk (2026-12-10)
  if (/^\/api\/nectar(\/token|\/people)?$/.test(path)) return nectarRoute(req, res, url, path); // shoutouts (2026-12-10)
  if (/^\/api\/bamboo(\/session)?$/.test(path)) return bambooRoute(req, res, url, path); // days off (2026-12-15)

  if ((req.method === 'PUT' || req.method === 'DELETE') && path === '/api/jira/token') {
    // the Setup's token box: into the keychain, or out of it
    const body = req.method === 'PUT' ? await jsonBody(req) : {};
    const token = req.method === 'PUT' ? (typeof body.token === 'string' ? body.token.trim() : '') : '';

    if (req.method === 'PUT' && !/^[\x21-\x7e]{8,1024}$/.test(token)) {
      return json(res, 400, { error: 'expected {token} — the API token, one line' });
    }

    try {
      await saveJiraToken(token);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }

    return json(res, 200, await jiraInfo());
  }

  if (req.method === 'PUT' && path === '/api/config') {
    // the settings' Setup: the keys given replace theirs, the rest stand
    reloadConfig(); // a hand edit since the last poll first: merged into, not saved over — nor a broken one written over
    if (configError) return json(res, 409, { error: `${configError} — fix it by hand, or delete it to start over` });
    const body = await jsonBody(req);
    // `create`: the welcome's "make it" — a root under the home that is not there yet is made, so a new Mac's ~/code can
    // be the answer before anything is cloned into it. Nowhere else: a typo in the Setup stays a refusal. Made once the
    // whole PUT holds, never in Claude Code's folder (2026-11-27, an outside audit's note: a refused PUT left its folders,
    // and ~/.claude/x was made — the board writes nothing there).
    const toMake = new Set();

    if (body.create === true && Array.isArray(body.roots)) {
      for (const root of body.roots) {
        const dir = typeof root?.dir === 'string' && root.dir.trim() ? resolve(expandHome(root.dir)) : '';

        if (!dir.startsWith(`${homedir()}/`) || existsSync(dir)) continue;

        if (inClaudeDir(dir)) {
          return json(res, 400, {
            error: `${tildePath(dir)} is in Claude Code's own folder — the board makes nothing there`,
          });
        }

        toMake.add(dir);
      }
    }

    const claim = claimWhy(body);

    if (claim) return json(res, 409, { error: claim });
    const asked = { edenSet: body.edenSet, bambooSet: body.bambooSet };

    delete body.who;
    delete body.away;

    // BambooHR's settings one at a time, put into what they are now: a page's copy of the rest may be behind another's,
    // and would switch back on what was just switched off there
    if (body.bambooSet && typeof body.bambooSet === 'object') {
      body.bamboo = { ...(setup.bamboo || {}), ...body.bambooSet };
      delete body.bambooSet;
    }

    // Eden's the same way, Book for me's own among them
    if (body.edenSet && typeof body.edenSet === 'object') {
      const was = setup.eden || {};

      body.eden = { ...was, ...body.edenSet };
      if (body.edenSet.auto) body.eden.auto = { ...(was.auto || {}), ...body.edenSet.auto };
      delete body.edenSet;
    }

    // and Nectar's
    if (body.nectarSet && typeof body.nectarSet === 'object') {
      body.nectar = { ...(setup.nectar || {}), ...body.nectarSet };
      delete body.nectarSet;
    }

    // and the car's, each part of it by its own keys
    if (body.carSet && typeof body.carSet === 'object') {
      const was = setup.car || {};

      body.car = { ...was, ...body.carSet }; // null takes one away

      for (const part of ['poll', 'alerts', 'controls']) {
        if (body.carSet[part]) body.car[part] = { ...(was[part] || {}), ...body.carSet[part] };
      }

      for (const key of Object.keys(body.car)) if (body.car[key] === null) delete body.car[key];
      delete body.carSet;
    }

    // and the music's
    if (body.musicSet && typeof body.musicSet === 'object') {
      body.music = { ...(setup.music || {}), ...body.musicSet };
      delete body.musicSet;
    }

    const result = cleanSetup(body, true, toMake);

    if (result.error) return json(res, 400, { error: result.error });

    for (const dir of toMake) {
      try {
        mkdirSync(dir, { recursive: true });
      } catch (error) {
        return json(res, 400, { error: `${tildePath(dir)}: ${error.message}` });
      }
    }

    const jiraWas = JSON.stringify(setup.jira ?? null);
    const chatWas = setup.chat?.repo ?? null;
    const lunchWas = JSON.stringify(setup.lunch ?? null);
    const musicWas = JSON.stringify(setup.music ?? null);
    const carWas = JSON.stringify(setup.car ?? null);
    const edenWas = JSON.stringify(setup.eden ?? null);
    const nectarWas = JSON.stringify(setup.nectar ?? null);
    const bambooWas = JSON.stringify(setup.bamboo ?? null);
    const prsWas = JSON.stringify(setup.prs ?? null);

    // kept first, then acted on: what is not saved is not switched on either
    const before = setup;
    const first = claimFirst(asked);

    if (first.error) return json(res, 500, { error: first.error });
    setSetup({ ...setup, ...result.setup });
    const failed = saveConfig();

    if (failed) {
      first.undo();
      setSetup(before);
      broadcast('config', boardConfig());
      return json(res, 500, { error: `not saved to ${tildePath(CONFIG_FILE)}: ${failed}` });
    }

    folderCache.clear();
    if (JSON.stringify(setup.jira ?? null) !== jiraWas) jiraReset();
    if ((setup.chat?.repo ?? null) !== chatWas) chatReset();
    if (JSON.stringify(setup.lunch ?? null) !== lunchWas) lunchSetupChanged(lunchWas);
    if (JSON.stringify(setup.music ?? null) !== musicWas) musicSetupChanged(musicWas);
    if (JSON.stringify(setup.car ?? null) !== carWas) carSetupChanged(carWas);
    if (JSON.stringify(setup.eden ?? null) !== edenWas) edenSetupChanged(edenWas);
    if (JSON.stringify(setup.nectar ?? null) !== nectarWas) nectarSetupChanged();
    if (JSON.stringify(setup.bamboo ?? null) !== bambooWas) bambooSetupChanged(bambooWas);
    if (asked.edenSet || asked.bambooSet) edenSay(); // whose word it is may have changed, and the setup not
    if (JSON.stringify(setup.prs ?? null) !== prsWas) tiesSoon(); // the second opinion switched: the ties it may settle

    broadcast('config', boardConfig());
    return json(res, 200, { ok: true, config: boardConfig() });
  }

  return NEXT;
}
