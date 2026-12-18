import type { InstalledPlugin, PluginsState } from './command-panels-types'

/** Settings → Plugins → Recommended: a short list, each from its maker's own repository. */
export interface RecommendedPlugin {
  /** name@marketplace, as `claude plugin install` takes it. */
  id: string
  title: string
  group: 'Any project' | 'Web' | 'Video' | 'Games'
  what: string
  /** Who made it, and where it comes from. */
  source: string
  sourceUrl: string
  /** What it adds to every message's context, from `claude plugin details` (December 2026). */
  tokens: number
  /** What it needs, or when to skip it. */
  note?: string
}

/** What `claude plugin marketplace add` takes for each marketplace named above. */
export const RECOMMENDED_MARKETPLACES: Readonly<Record<string, string>> = {
  'claude-plugins-official': 'anthropics/claude-plugins-official',
  delegatto: 'niftiest/claude-skills',
  humanizer: 'blader/humanizer'
}

export const RECOMMENDED: readonly RecommendedPlugin[] = [
  {
    id: 'superpowers@claude-plugins-official', title: 'Superpowers', group: 'Any project', tokens: 706,
    what: 'Has Claude ask what you want, write a plan, test first and check its work before calling it done.',
    source: 'Jesse Vincent', sourceUrl: 'https://github.com/obra/superpowers'
  },
  {
    id: 'mattpocock-skills@claude-plugins-official', title: 'Matt Pocock’s skills', group: 'Any project', tokens: 1169,
    what: 'Smaller planning, debugging and review skills that you mostly start yourself.',
    source: 'Matt Pocock', sourceUrl: 'https://github.com/mattpocock/skills',
    note: 'Covers the same ground as Superpowers. Pick one.'
  },
  {
    id: 'code-review@claude-plugins-official', title: 'Code Review', group: 'Any project', tokens: 13,
    what: 'Reviews a pull request with several agents and drops the findings it isn’t sure of.',
    source: 'Anthropic', sourceUrl: 'https://github.com/anthropics/claude-plugins-public/tree/main/plugins/code-review'
  },
  {
    id: 'skill-creator@claude-plugins-official', title: 'Skill Creator', group: 'Any project', tokens: 87,
    what: 'Helps you write your own skills and test that they work.',
    source: 'Anthropic', sourceUrl: 'https://github.com/anthropics/claude-plugins-official/tree/main/plugins/skill-creator'
  },
  {
    id: 'humanizer@humanizer', title: 'Humanizer', group: 'Any project', tokens: 159,
    what: 'Rewrites text that sounds like AI wrote it, without changing what it says.',
    source: 'Siqi Chen', sourceUrl: 'https://github.com/blader/humanizer'
  },
  {
    id: 'deeper-not-bigger@delegatto', title: 'Deeper, not bigger', group: 'Any project', tokens: 183,
    what: 'Reworks a task the way an expert in that field would, without adding to it. Based on Felix Rieseberg’s depth prompt.',
    source: 'Delegatto Developer', sourceUrl: 'https://github.com/niftiest/claude-skills'
  },
  {
    id: 'youtube-transcript@delegatto', title: 'YouTube Transcript', group: 'Any project', tokens: 62,
    what: 'Gets a YouTube video’s captions as plain text, so Claude can read it. No API key.',
    source: 'Michal Parkola', sourceUrl: 'https://github.com/michalparkola/tapestry-skills',
    note: 'Uses yt-dlp, and installs it if you don’t have it.'
  },
  {
    id: 'frontend-design@claude-plugins-official', title: 'Frontend Design', group: 'Web', tokens: 59,
    what: 'Gives pages and interfaces a look of their own instead of the usual AI one.',
    source: 'Anthropic', sourceUrl: 'https://github.com/anthropics/claude-plugins-public/tree/main/plugins/frontend-design'
  },
  {
    id: 'playwright-cli@delegatto', title: 'Playwright CLI', group: 'Web', tokens: 27,
    what: 'Lets Claude open your site in a real browser, click through it and check the result.',
    source: 'Microsoft', sourceUrl: 'https://github.com/microsoft/playwright-cli',
    note: 'Needs Node.js.'
  },
  {
    id: 'selenium@delegatto', title: 'Selenium', group: 'Web', tokens: 137,
    what: 'Writes and fixes Selenium browser tests.',
    source: 'TestMu AI (LambdaTest)', sourceUrl: 'https://github.com/LambdaTest/agent-skills',
    note: 'For projects that already use Selenium. Otherwise choose Playwright CLI.'
  },
  {
    id: 'remotion@delegatto', title: 'Remotion', group: 'Video', tokens: 358,
    what: 'Makes videos from React code: titles, captions, maps and motion graphics.',
    source: 'Remotion', sourceUrl: 'https://github.com/remotion-dev/skills',
    note: 'Needs Node.js. Larger companies need a paid Remotion license.'
  },
  {
    id: 'unity@claude-plugins-official', title: 'Unity', group: 'Games', tokens: 2049,
    what: 'Unity’s own skills for scenes, shaders, multiplayer and more.',
    source: 'Unity Technologies', sourceUrl: 'https://github.com/Unity-Technologies/unity-agent-plugin',
    note: 'Adds a lot to every message, so install it for your Unity project only.'
  },
  {
    id: 'unreal-engine-skills-for-claude-code@claude-plugins-official', title: 'Unreal Engine', group: 'Games', tokens: 813,
    what: 'Controls the Unreal Editor from Claude: actors, blueprints, materials and more.',
    source: 'Epic Games', sourceUrl: 'https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin',
    note: 'Best installed for your Unreal project only.'
  }
]

const samePath = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** Whether this project has it: installed for all projects, or for this one. */
export function installedHere(id: string, installed: readonly InstalledPlugin[], cwd: string | null): boolean {
  return installed.some(p => p.id === id && (p.projectPath === null || (cwd !== null && samePath(p.projectPath) === samePath(cwd))))
}

/** The `claude plugin` commands that install one: its marketplace is added if it's missing, or
 *  updated if the copy on this PC doesn't list the plugin yet. */
export function installSteps(id: string, state: PluginsState, scope: string): string[][] {
  const market = id.slice(id.lastIndexOf('@') + 1)
  const steps: string[][] = []
  if (!state.marketplaces.some(m => m.name === market)) steps.push(['marketplace', 'add', RECOMMENDED_MARKETPLACES[market]!])
  else if (!state.available.some(p => p.id === id)) steps.push(['marketplace', 'update', market])
  return [...steps, ['install', id, '--scope', scope]]
}
