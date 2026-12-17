/**
 * Capability-aware workflow planner — pure TypeScript, no
 * VS Code dependency.
 *
 * Instead of one command at a time, this plans a whole task
 * as ordered spoken steps. Every step names an exact voice
 * phrase that already exists (workflowPlan.test.ts runs
 * every phrase, and every fallback phrase, through the real
 * parser and asserts a non-unknown intent), the capability
 * it needs, and what to do instead when that capability is
 * missing here: no AI key falls back to a deterministic
 * explain step, no test script falls back to a build, and
 * git steps are skipped with the reason spoken when this
 * is not a git repository.
 *
 * The planner only plans. It never executes a step, never
 * commits, pushes or runs anything, and every format says
 * so. Commit and push steps are flagged destructive: they
 * happen only when the user says that command themselves.
 */

export type WorkflowLanguage = 'en' | 'hi';

export type CapabilityId =
  | 'git'
  | 'tests'
  | 'ai'
  | 'terminal'
  | 'readme'
  | 'build';

export type CapabilityState = 'present' | 'missing' | 'unknown';

export type Capabilities = Record<CapabilityId, CapabilityState>;

export const CAPABILITY_IDS: CapabilityId[] = [
  'git',
  'tests',
  'ai',
  'terminal',
  'readme',
  'build',
];

const CAPABILITY_LABEL: Record<
  CapabilityId,
  { en: string; hi: string; missingNote: string; missingNoteHi: string }
> = {
  git: {
    en: 'git repository',
    hi: 'git repository',
    missingNote:
      'git steps are skipped; nothing here can be committed or pushed until this folder is a git repository',
    missingNoteHi:
      'git वाले steps छोड़े जाएँगे; जब तक यह folder git repository नहीं है, यहाँ commit या push नहीं हो सकता',
  },
  tests: {
    en: 'test script',
    hi: 'test script',
    missingNote:
      'test steps fall back to running the build, or to listing scripts so you can pick a check that exists',
    missingNoteHi:
      'test वाले steps की जगह build चलाना, या scripts की list सुनकर मौजूद check चुनना होगा',
  },
  ai: {
    en: 'AI key',
    hi: 'AI key',
    missingNote:
      'AI steps fall back to the deterministic explain commands, which need no key and no network',
    missingNoteHi:
      'AI वाले steps की जगह बिना key और बिना network वाले deterministic explain commands चलेंगे',
  },
  terminal: {
    en: 'terminal',
    hi: 'terminal',
    missingNote:
      'terminal steps cannot be checked from here; open the terminal yourself when a step needs one',
    missingNoteHi:
      'terminal वाले steps यहाँ से जाँचे नहीं जा सकते; जब किसी step को terminal चाहिए, खुद खोलिए',
  },
  readme: {
    en: 'README',
    hi: 'README',
    missingNote:
      'README steps fall back to the workspace summary and file list',
    missingNoteHi:
      'README वाले steps की जगह workspace summary और file list सुनिए',
  },
  build: {
    en: 'build script',
    hi: 'build script',
    missingNote:
      'build steps fall back to listing scripts so you can pick a check that exists',
    missingNoteHi:
      'build वाले steps की जगह scripts की list सुनकर मौजूद check चुनिए',
  },
};

export interface WorkflowStep {
  /** Plain-language purpose, English. */
  purpose: string;
  /** Plain-language purpose, Hindi (Devanagari). */
  purposeHi: string;
  /** Exact voice phrase to say. Must parse in the real parser. */
  phrase: string;
  /** Capability this step needs, if any. */
  capability?: CapabilityId;
  /** Phrase to say instead when the capability is missing. */
  fallbackPhrase?: string;
  fallbackPurpose?: string;
  fallbackPurposeHi?: string;
  /**
   * When true, a missing capability skips the step (spoken,
   * with the reason) instead of substituting a fallback.
   * Used for git steps outside a repository.
   */
  skipWhenMissing?: boolean;
  /** Commit/push: only ever on the user's own explicit command. */
  destructive?: boolean;
}

export interface Workflow {
  id: string;
  title: string;
  titleHi: string;
  /** Goal keywords, English, Hinglish and Devanagari Hindi. */
  keywords: string[];
  steps: WorkflowStep[];
}

export const WORKFLOWS: Workflow[] = [
  {
    id: 'fix-failing-test',
    title: 'fix a failing test',
    titleHi: 'fail हो रहा test ठीक करना',
    keywords: [
      'fix a failing test',
      'fix the failing test',
      'failing test',
      'fix this test',
      'test is failing',
      'tests are failing',
      'test fail',
      'test theek',
      'test thik',
      'fail ho raha test',
      'टेस्ट ठीक',
      'fail हो रहा test',
    ],
    steps: [
      {
        purpose: 'run the tests and hear what actually fails',
        purposeHi: 'tests चलाकर सुनिए कि असल में क्या fail हो रहा है',
        phrase: 'run tests',
        capability: 'tests',
        fallbackPhrase: 'run build',
        fallbackPurpose:
          'there is no test script here, so run the build as the check instead',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए check के तौर पर build चलाइए',
      },
      {
        purpose: 'hear the last test results in detail',
        purposeHi: 'पिछले test results विस्तार से सुनिए',
        phrase: 'test results',
      },
      {
        purpose: 'list the errors the editor already knows about',
        purposeHi: 'editor को पहले से पता errors की list सुनिए',
        phrase: 'list errors',
      },
      {
        purpose: 'ask AI why this error happens',
        purposeHi: 'AI से पूछिए कि यह error क्यों आ रहा है',
        phrase: 'explain this error with ai',
        capability: 'ai',
        fallbackPhrase: 'explain this error',
        fallbackPurpose:
          'without an AI key, hear the deterministic explanation of this error instead',
        fallbackPurposeHi:
          'AI key के बिना, इस error की deterministic explanation सुनिए',
      },
      {
        purpose: 'ask for a suggested fix for this error',
        purposeHi: 'इस error के लिए सुझाया गया fix माँगिए',
        phrase: 'suggest a fix for this error',
        capability: 'ai',
        fallbackPhrase: 'explain this function',
        fallbackPurpose:
          'without an AI key, hear what this function does so you can fix it yourself',
        fallbackPurposeHi:
          'AI key के बिना, सुनिए कि यह function क्या करता है ताकि आप खुद ठीक कर सकें',
      },
      {
        purpose: 'run the tests again to prove the fix',
        purposeHi: 'fix साबित करने के लिए tests फिर चलाइए',
        phrase: 'run tests',
        capability: 'tests',
        fallbackPhrase: 'list scripts',
        fallbackPurpose:
          'there is no test script here, so list the scripts and pick a check that exists',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए scripts की list सुनकर मौजूद check चुनिए',
      },
    ],
  },
  {
    id: 'understand-codebase',
    title: 'understand a new codebase',
    titleHi: 'नया codebase समझना',
    keywords: [
      'understand a new codebase',
      'understand this codebase',
      'understand the codebase',
      'new codebase',
      'understand this project',
      'understand this repo',
      'explore this codebase',
      'codebase samajhna',
      'codebase samjho',
      'project samajhna',
      'codebase समझना',
      'project समझना',
    ],
    steps: [
      {
        purpose: 'hear the shape of this workspace first',
        purposeHi: 'पहले इस workspace का आकार सुनिए',
        phrase: 'workspace summary',
      },
      {
        purpose: 'take the guided walk through this repo',
        purposeHi: 'इस repo की guided walk लीजिए',
        phrase: 'walk me through this repo',
      },
      {
        purpose: 'open the README for the project story',
        purposeHi: 'project की कहानी के लिए README खोलिए',
        phrase: 'open file readme',
        capability: 'readme',
        fallbackPhrase: 'list files',
        fallbackPurpose:
          'there is no README here, so list the files and start from the names',
        fallbackPurposeHi:
          'यहाँ README नहीं है, इसलिए files की list सुनकर नामों से शुरू कीजिए',
      },
      {
        purpose: 'hear which scripts this project can run',
        purposeHi: 'सुनिए कि यह project कौन सी scripts चला सकता है',
        phrase: 'list scripts',
      },
      {
        purpose: 'hear what this project depends on',
        purposeHi: 'सुनिए कि यह project किन चीज़ों पर निर्भर है',
        phrase: 'list dependencies',
      },
      {
        purpose: 'explain the file you land in, without AI',
        purposeHi: 'जिस file में पहुँचें, उसे बिना AI समझिए',
        phrase: 'explain this file',
      },
    ],
  },
  {
    id: 'add-feature',
    title: 'add a feature safely',
    titleHi: 'सुरक्षित तरीके से feature जोड़ना',
    keywords: [
      'add a feature',
      'add feature',
      'new feature',
      'feature add',
      'build a feature',
      'feature jodna',
      'feature add karna',
      'feature जोड़ना',
      'feature add करना',
    ],
    steps: [
      {
        purpose: 'check for uncommitted work before you start',
        purposeHi: 'शुरू करने से पहले uncommitted काम जाँचिए',
        phrase: 'git status',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose: 'remind yourself of the workspace shape',
        purposeHi: 'workspace का आकार फिर से सुनिए',
        phrase: 'workspace summary',
      },
      {
        purpose: 'hear the TODOs already waiting in this file',
        purposeHi: 'इस file में पहले से मौजूद TODOs सुनिए',
        phrase: 'list todos',
      },
      {
        purpose: 'generate tests for the new behaviour',
        purposeHi: 'नए behaviour के लिए tests बनाइए',
        phrase: 'generate tests',
        capability: 'tests',
        fallbackPhrase: 'preview tests for this function',
        fallbackPurpose:
          'there is no test script here, so preview tests for this function before writing any',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए tests लिखने से पहले इस function के tests preview कीजिए',
      },
      {
        purpose: 'run the tests before and after your change',
        purposeHi: 'अपने बदलाव से पहले और बाद में tests चलाइए',
        phrase: 'run tests',
        capability: 'tests',
        fallbackPhrase: 'run build',
        fallbackPurpose:
          'there is no test script here, so run the build as the check instead',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए check के तौर पर build चलाइए',
      },
      {
        purpose: 'review your changes before calling it done',
        purposeHi: 'खत्म मानने से पहले अपने बदलाव review कीजिए',
        phrase: 'review my changes',
        capability: 'git',
        skipWhenMissing: true,
      },
    ],
  },
  {
    id: 'review-before-commit',
    title: 'review before committing',
    titleHi: 'commit से पहले review करना',
    keywords: [
      'review before committing',
      'review before commit',
      'before committing',
      'before i commit',
      'review my work',
      'commit se pehle review',
      'commit से पहले review',
    ],
    steps: [
      {
        purpose: 'see what is changed and what is staged',
        purposeHi: 'देखिए क्या बदला है और क्या staged है',
        phrase: 'git status',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose: 'hear the diff itself',
        purposeHi: 'diff खुद सुनिए',
        phrase: 'show diff',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose: 'get the spoken review of your changes',
        purposeHi: 'अपने बदलावों का बोला गया review सुनिए',
        phrase: 'review my changes',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose: 'run the tests one last time',
        purposeHi: 'आखिरी बार tests चलाइए',
        phrase: 'run tests',
        capability: 'tests',
        fallbackPhrase: 'run build',
        fallbackPurpose:
          'there is no test script here, so run the build as the check instead',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए check के तौर पर build चलाइए',
      },
      {
        purpose: 'make sure no errors are left in the workspace',
        purposeHi: 'पक्का कीजिए कि workspace में कोई error बाकी नहीं',
        phrase: 'list errors in the workspace',
      },
      {
        purpose:
          'commit, replacing the words after message with your own message',
        purposeHi:
          'commit कीजिए, message के बाद के शब्दों की जगह अपना message रखकर',
        phrase: 'commit with message your message here',
        capability: 'git',
        skipWhenMissing: true,
        destructive: true,
      },
    ],
  },
  {
    id: 'debug-error',
    title: 'debug an error',
    titleHi: 'error debug करना',
    keywords: [
      'debug an error',
      'debug this error',
      'fix this error',
      'fix the error',
      'fix an error',
      'debug',
      'error theek',
      'error thik',
      'error debug karna',
      'error ठीक',
      'error debug करना',
    ],
    steps: [
      {
        purpose: 'list the errors in this file',
        purposeHi: 'इस file के errors की list सुनिए',
        phrase: 'list errors',
      },
      {
        purpose: 'jump to the next error',
        purposeHi: 'अगले error पर जाइए',
        phrase: 'next error',
      },
      {
        purpose: 'hear the deterministic explanation first',
        purposeHi: 'पहले deterministic explanation सुनिए',
        phrase: 'explain this error',
      },
      {
        purpose: 'ask AI about this error if you want more',
        purposeHi: 'और चाहिए तो AI से इस error के बारे में पूछिए',
        phrase: 'explain this error with ai',
        capability: 'ai',
        fallbackPhrase: 'explain this function',
        fallbackPurpose:
          'without an AI key, hear what this function does instead',
        fallbackPurposeHi:
          'AI key के बिना, सुनिए कि यह function क्या करता है',
      },
      {
        purpose: 'set a breakpoint where it goes wrong',
        purposeHi: 'जहाँ गड़बड़ होती है वहाँ breakpoint लगाइए',
        phrase: 'set breakpoint',
      },
      {
        purpose: 'start debugging and hear the variables',
        purposeHi: 'debugging शुरू करके variables सुनिए',
        phrase: 'start debugging',
        capability: 'terminal',
      },
      {
        purpose: 'read the variables at the breakpoint',
        purposeHi: 'breakpoint पर variables पढ़िए',
        phrase: 'read variables',
      },
    ],
  },
  {
    id: 'ship-release',
    title: 'ship a release',
    titleHi: 'release भेजना',
    keywords: [
      'ship a release',
      'ship the release',
      'ship it',
      'release',
      'publish a release',
      'release bhejna',
      'release भेजना',
    ],
    steps: [
      {
        purpose: 'check nothing uncommitted is being left behind',
        purposeHi: 'जाँचिए कि कोई uncommitted काम पीछे नहीं छूट रहा',
        phrase: 'git status',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose: 'run the full test suite',
        purposeHi: 'पूरी test suite चलाइए',
        phrase: 'run tests',
        capability: 'tests',
        fallbackPhrase: 'run build',
        fallbackPurpose:
          'there is no test script here, so run the build as the check instead',
        fallbackPurposeHi:
          'यहाँ test script नहीं है, इसलिए check के तौर पर build चलाइए',
      },
      {
        purpose: 'run the build the way users will get it',
        purposeHi: 'build वैसे चलाइए जैसे users को मिलेगा',
        phrase: 'run build',
        capability: 'build',
        fallbackPhrase: 'list scripts',
        fallbackPurpose:
          'there is no build script here, so list the scripts and pick the release check that exists',
        fallbackPurposeHi:
          'यहाँ build script नहीं है, इसलिए scripts की list सुनकर मौजूद release check चुनिए',
      },
      {
        purpose: 'read the changelog before you announce anything',
        purposeHi: 'कुछ घोषित करने से पहले changelog पढ़िए',
        phrase: 'read the changelog',
        capability: 'readme',
        fallbackPhrase: 'list changelog versions',
        fallbackPurpose:
          'no README was found here, so list the changelog versions to see what exists',
        fallbackPurposeHi:
          'यहाँ README नहीं मिला, इसलिए changelog versions की list सुनकर देखिए क्या मौजूद है',
      },
      {
        purpose: 'review the final changes once more',
        purposeHi: 'आखिरी बदलाव एक बार फिर review कीजिए',
        phrase: 'review my changes',
        capability: 'git',
        skipWhenMissing: true,
      },
      {
        purpose:
          'commit the release, replacing the words after message with your own message',
        purposeHi:
          'release commit कीजिए, message के बाद के शब्दों की जगह अपना message रखकर',
        phrase: 'commit with message your message here',
        capability: 'git',
        skipWhenMissing: true,
        destructive: true,
      },
      {
        purpose: 'push only when you are sure',
        purposeHi: 'push तभी कीजिए जब पक्का हो',
        phrase: 'push',
        capability: 'git',
        skipWhenMissing: true,
        destructive: true,
      },
    ],
  },
];

/**
 * Match a spoken goal to a workflow. Longest keyword wins,
 * so "fix this error" beats the bare "debug" inside a
 * longer goal and "review before committing" is never read
 * as a plain commit. Undefined for an unknown goal: the
 * caller then honestly lists what can be planned.
 */
export function matchWorkflow(goal: string): Workflow | undefined {
  const text = goal.trim().toLowerCase().replace(/[?.!]+$/, '');
  if (!text) {
    return undefined;
  }
  let best: Workflow | undefined;
  let bestLength = 0;
  for (const workflow of WORKFLOWS) {
    if (text === workflow.id || text === workflow.title) {
      return workflow;
    }
    for (const keyword of workflow.keywords) {
      if (text.includes(keyword) && keyword.length > bestLength) {
        best = workflow;
        bestLength = keyword.length;
      }
    }
  }
  return best;
}

export type ResolvedStatus = 'ready' | 'fallback' | 'skipped' | 'unknown';

export interface ResolvedStep {
  step: WorkflowStep;
  status: ResolvedStatus;
  /** Phrase to say; undefined when the step is skipped. */
  phrase?: string;
  purpose: string;
  purposeHi: string;
  destructive: boolean;
}

/**
 * Resolve one workflow against what this workspace can
 * actually do. A missing capability substitutes the
 * fallback phrase, or skips the step when the step says so
 * (git outside a repository). An unknown capability keeps
 * the original step but marks it unknown, so the spoken
 * plan says it could not be checked rather than guessing.
 */
export function resolvePlan(
  workflow: Workflow,
  capabilities: Capabilities,
): ResolvedStep[] {
  return workflow.steps.map((step) => {
    const base = {
      step,
      destructive: step.destructive === true,
    };
    if (!step.capability) {
      return {
        ...base,
        status: 'ready' as const,
        phrase: step.phrase,
        purpose: step.purpose,
        purposeHi: step.purposeHi,
      };
    }
    const state = capabilities[step.capability];
    if (state === 'present') {
      return {
        ...base,
        status: 'ready' as const,
        phrase: step.phrase,
        purpose: step.purpose,
        purposeHi: step.purposeHi,
      };
    }
    if (state === 'unknown') {
      return {
        ...base,
        status: 'unknown' as const,
        phrase: step.phrase,
        purpose: step.purpose,
        purposeHi: step.purposeHi,
      };
    }
    if (step.skipWhenMissing || !step.fallbackPhrase) {
      return {
        ...base,
        status: 'skipped' as const,
        purpose: step.purpose,
        purposeHi: step.purposeHi,
      };
    }
    return {
      ...base,
      status: 'fallback' as const,
      phrase: step.fallbackPhrase,
      purpose: step.fallbackPurpose ?? step.purpose,
      purposeHi: step.fallbackPurposeHi ?? step.purposeHi,
    };
  });
}

function plannerOnlyNote(language: WorkflowLanguage): string {
  return language === 'hi'
    ? 'मैं सिर्फ plan बना रहा हूँ: कोई step चलाया नहीं गया, कुछ commit, push या run नहीं हुआ। हर step तभी होगा जब आप खुद वह command कहेंगे।'
    : 'I am only planning: no step was run, and nothing was committed, pushed or executed. Each step happens only when you say that command yourself.';
}

/** Spoken plan for one workflow in this workspace. */
export function formatWorkflowPlan(
  workflow: Workflow,
  capabilities: Capabilities,
  language: WorkflowLanguage = 'en',
): string {
  const hi = language === 'hi';
  const resolved = resolvePlan(workflow, capabilities);
  const sentences: string[] = [
    hi
      ? `${workflow.titleHi} का plan, ${resolved.length} steps, इस workspace के हिसाब से।`
      : `Plan to ${workflow.title}: ${resolved.length} steps, adjusted to this workspace.`,
  ];
  resolved.forEach((item, index) => {
    const number = index + 1;
    if (item.status === 'skipped') {
      const label = item.step.capability
        ? CAPABILITY_LABEL[item.step.capability][hi ? 'hi' : 'en']
        : '';
      sentences.push(
        hi
          ? `Step ${number} छोड़ा गया (${item.purposeHi}): यहाँ ${label} नहीं है, इसलिए यह step यहाँ हो ही नहीं सकता।`
          : `Step ${number} skipped (${item.purpose}): there is no ${label} here, so this step cannot happen here.`,
      );
      return;
    }
    const notes: string[] = [];
    if (item.status === 'fallback' && item.step.capability) {
      const label = CAPABILITY_LABEL[item.step.capability][hi ? 'hi' : 'en'];
      notes.push(
        hi
          ? `यहाँ ${label} नहीं है, इसलिए बदला गया step`
          : `adjusted because there is no ${label} here`,
      );
    }
    if (item.status === 'unknown' && item.step.capability) {
      const label = CAPABILITY_LABEL[item.step.capability][hi ? 'hi' : 'en'];
      notes.push(
        hi
          ? `${label} है या नहीं, यह मैं यहाँ से जाँच नहीं सका`
          : `I could not check from here whether ${label} is available`,
      );
    }
    if (item.destructive) {
      notes.push(
        hi
          ? 'यह destructive step है: यह तभी होगा जब आप खुद स्पष्ट रूप से यह command कहेंगे, मैं इसे कभी खुद नहीं चलाऊँगा'
          : 'this is a destructive step: it happens only on your own explicit command, I will never run it for you',
      );
    }
    const note = notes.length ? ` (${notes.join('; ')})` : '';
    sentences.push(
      hi
        ? `Step ${number}: ${item.purposeHi}। कहिए: "${item.phrase}"${note}।`
        : `Step ${number}: ${item.purpose}. Say: "${item.phrase}"${note}.`,
    );
  });
  sentences.push(plannerOnlyNote(language));
  return sentences.join(' ');
}

/** Honest list of what can be planned, for an unknown goal. */
export function formatWorkflowList(
  language: WorkflowLanguage = 'en',
): string {
  const hi = language === 'hi';
  const titles = WORKFLOWS.map((w) => (hi ? w.titleHi : w.title)).join(
    hi ? ', ' : ', ',
  );
  return hi
    ? `मैं इन ${WORKFLOWS.length} workflows का plan बना सकता हूँ: ${titles}। कहिए, जैसे: "feature add karne ka plan banao"। ${plannerOnlyNote(language)}`
    : `I can plan ${WORKFLOWS.length} workflows: ${titles}. Say, for example: "plan how to fix this error". ${plannerOnlyNote(language)}`;
}

export function formatUnknownGoal(
  goal: string,
  language: WorkflowLanguage = 'en',
): string {
  const hi = language === 'hi';
  const said = goal.trim();
  const echo = said.length > 60 ? `${said.slice(0, 60)}…` : said;
  return hi
    ? `मुझे "${echo}" का plan बनाना नहीं आता, और मैं अंदाज़ा नहीं लगाऊँगा। ${formatWorkflowList(language)}`
    : `I do not know how to plan "${echo}", and I will not guess. ${formatWorkflowList(language)}`;
}

/**
 * Present vs missing capabilities for this workspace, with
 * the fallback note for each missing one. When a workflow
 * is named, only the capabilities that workflow needs are
 * reported, and the answer says whether it can run as
 * planned, with fallbacks, or with steps skipped.
 */
export function formatCapabilities(
  capabilities: Capabilities,
  language: WorkflowLanguage = 'en',
  workflow?: Workflow,
): string {
  const hi = language === 'hi';
  const needed = workflow
    ? CAPABILITY_IDS.filter((id) =>
        workflow.steps.some((step) => step.capability === id),
      )
    : CAPABILITY_IDS;
  const present = needed.filter((id) => capabilities[id] === 'present');
  const missing = needed.filter((id) => capabilities[id] === 'missing');
  const unknown = needed.filter((id) => capabilities[id] === 'unknown');
  const label = (id: CapabilityId) =>
    CAPABILITY_LABEL[id][hi ? 'hi' : 'en'];
  const sentences: string[] = [];
  if (workflow) {
    sentences.push(
      hi
        ? `${workflow.titleHi} के लिए इस workspace की जाँच।`
        : `Capability check for ${workflow.title} in this workspace.`,
    );
  } else {
    sentences.push(
      hi
        ? 'इस workspace की capability जाँच।'
        : 'Capability check for this workspace.',
    );
  }
  sentences.push(
    present.length
      ? hi
        ? `मौजूद है: ${present.map(label).join(', ')}।`
        : `Present: ${present.map(label).join(', ')}.`
      : hi
        ? 'जाँची गई चीज़ों में से कुछ भी मौजूद नहीं मिला।'
        : 'None of the checked capabilities were found present.',
  );
  for (const id of missing) {
    sentences.push(
      hi
        ? `नहीं है: ${label(id)} — ${CAPABILITY_LABEL[id].missingNoteHi}।`
        : `Missing: ${label(id)} — ${CAPABILITY_LABEL[id].missingNote}.`,
    );
  }
  for (const id of unknown) {
    sentences.push(
      hi
        ? `पता नहीं: ${label(id)} है या नहीं, यह मैं यहाँ से जाँच नहीं सका, और मैं कोई key value कभी नहीं पढ़ता या बोलता।`
        : `Unknown: I could not check from here whether ${label(id)} is available, and I never read or speak any key value.`,
    );
  }
  if (workflow) {
    const resolved = resolvePlan(workflow, capabilities);
    const skipped = resolved.filter((s) => s.status === 'skipped').length;
    const fallbacks = resolved.filter(
      (s) => s.status === 'fallback',
    ).length;
    sentences.push(
      hi
        ? `इस workspace में यह plan ${fallbacks} बदले हुए steps और ${skipped} छोड़े गए steps के साथ चलेगा।`
        : `In this workspace this plan runs with ${fallbacks} adjusted step${fallbacks === 1 ? '' : 's'} and ${skipped} skipped step${skipped === 1 ? '' : 's'}.`,
    );
  }
  sentences.push(plannerOnlyNote(language));
  return sentences.join(' ');
}

export function formatNoWorkspace(
  language: WorkflowLanguage = 'en',
): string {
  return language === 'hi'
    ? `कोई workspace खुला नहीं है, इसलिए मैं capabilities जाँच नहीं सकता। फिर भी ${formatWorkflowList(language)}`
    : `No workspace is open, so I cannot check capabilities here. Still, ${formatWorkflowList(language).charAt(0).toLowerCase()}${formatWorkflowList(language).slice(1)}`;
}
