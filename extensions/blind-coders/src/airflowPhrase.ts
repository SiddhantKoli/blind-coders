/**
 * Airflow DAG reader voice phrases — pure TypeScript, no
 * VS Code dependency. Kept out of parser.ts's
 * parseVoiceCommand body (TS2563 size limit, same reason
 * conanPhrase.ts exists). The parser calls this after the
 * ansible, dbt, bazel, cmake and conan phrases and before
 * the ask-codebase catch-all, so "what does this dag do"
 * and "what runs after the extract task" are read as DAG
 * questions, not codebase questions.
 *
 * Explain/list phrases name dag or airflow, so neighbours
 * keep their intents: "list tasks" stays the tasks voice,
 * "list ansible tasks" stays Ansible, "list dbt models"
 * stays dbt, "explain this file" stays the file summary,
 * and "what does the app target depend on" stays Bazel
 * (a dependency question naming a target is never claimed
 * here). "Explain this dag with ai" is left for the AI
 * phrases. Negations are refused outright. Asked in Hindi
 * or Hinglish, the answer is spoken back in Hindi.
 */

import type { Intent } from './parser';

const EXPLAIN_EN = new Set([
  'explain this dag',
  'explain the dag',
  'explain dag',
  'explain this airflow dag',
  'explain the airflow dag',
  'explain airflow dag',
  'explain this airflow',
  'explain airflow',
  'describe this dag',
  'describe the dag',
  'describe this airflow dag',
  'read this dag',
  'read the dag',
  'what is in this dag',
  'what does this dag do',
  'what is this dag',
  'dag summary',
  'airflow dag summary',
  'summarize this dag',
  'summarise this dag',
  'how is this dag scheduled',
  'when does this dag run',
  'what is the schedule of this dag',
  'what schedule does this dag have',
]);

const LIST_EN = new Set([
  'list dag tasks',
  'list the dag tasks',
  'list tasks in this dag',
  'list tasks in the dag',
  'list airflow tasks',
  'list the airflow tasks',
  'show dag tasks',
  'show the dag tasks',
  'dag tasks',
  'airflow tasks',
  'what tasks are in this dag',
  'what tasks does this dag have',
  'how many tasks are in this dag',
  'how many tasks does this dag have',
]);

const EXPLAIN_HI = new Set([
  'dag samjhao',
  'yeh dag samjhao',
  'ye dag samjhao',
  'is dag ko samjhao',
  'airflow dag samjhao',
  'yeh airflow dag samjhao',
  'is airflow dag ko samjhao',
  'dag batao',
  'airflow dag batao',
  'dag samjha do',
  'dag kab chalta hai',
  'dag ka schedule batao',
  'यह dag समझाओ',
  'dag समझाओ',
  'यह airflow dag समझाओ',
  'airflow dag समझाओ',
  'एयरफ्लो dag समझाओ',
  'dag बताओ',
  'dag कब चलता है',
  'dag का schedule बताओ',
]);

const LIST_HI = new Set([
  'dag ke tasks batao',
  'dag tasks batao',
  'is dag ke tasks batao',
  'dag ke task batao',
  'airflow ke tasks batao',
  'airflow dag ke tasks batao',
  'dag ke tasks dikhao',
  'dag के tasks बताओ',
  'इस dag के tasks बताओ',
  'airflow के tasks बताओ',
  'dag के task बताओ',
]);

type Direction = 'after' | 'before' | 'both';

interface DependencyPattern {
  pattern: RegExp;
  direction: Direction;
  language: 'en' | 'hi';
}

/** A spoken task name: words, underscores and hyphens. */
const NAME = '([a-z0-9][a-z0-9_ -]*?)';

const DEPENDENCY_PATTERNS: DependencyPattern[] = [
  {
    pattern: new RegExp(
      `^(?:in (?:this|the) dag )?(?:what|which tasks?) runs? after (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'after',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^(?:in (?:this|the) dag )?(?:what|which tasks?) runs? before (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'before',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what comes (?:after) (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'after',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what comes (?:before) (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'before',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what is downstream of (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'after',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what is upstream of (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'before',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what depends on (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'after',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what does (?:the )?${NAME}(?: task)? depend on$`,
    ),
    direction: 'before',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^(?:show |list )?(?:the )?dependencies of (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'both',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^what are the dependencies of (?:the )?${NAME}(?: task)?$`,
    ),
    direction: 'both',
    language: 'en',
  },
  {
    pattern: new RegExp(`^${NAME} task dependencies$`),
    direction: 'both',
    language: 'en',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? ke baad kya (?:chalta hai|run hota hai|chalega)$`,
    ),
    direction: 'after',
    language: 'hi',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? (?:ke|se) pehle kya (?:chalta hai|run hota hai)$`,
    ),
    direction: 'before',
    language: 'hi',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? ki dependencies batao$`,
    ),
    direction: 'both',
    language: 'hi',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? के बाद क्या चलता है$`,
    ),
    direction: 'after',
    language: 'hi',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? (?:के|से) पहले क्या चलता है$`,
    ),
    direction: 'before',
    language: 'hi',
  },
  {
    pattern: new RegExp(
      `^${NAME}(?: task)? की dependencies बताओ$`,
    ),
    direction: 'both',
    language: 'hi',
  },
];

/** Names that are really a neighbour's, never a DAG task. */
const NOT_A_TASK = new Set([
  'this',
  'the',
  'it',
  'dag',
  'airflow',
  'file',
  'playbook',
  'target',
  'cmake',
  'makefile',
  'gradle',
  'bazel',
]);

function usableTaskName(name: string): string | undefined {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (
    trimmed === '' ||
    NOT_A_TASK.has(trimmed) ||
    /\btarget\b/.test(trimmed) ||
    /\bplaybook\b/.test(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

export function parseAirflowPhrase(
  text: string,
  raw: string,
): Intent | undefined {
  const namesDag = /\bdag\b|\bairflow\b|एयरफ्लो/.test(text);
  const dependencyShaped =
    /\bruns? (?:after|before)\b|\bdownstream\b|\bupstream\b|\bdepend/.test(
      text,
    ) ||
    /के बाद क्या|के पहले क्या|से पहले क्या|ke baad kya|ke pehle kya|se pehle kya/.test(
      text,
    );
  if (!namesDag && !dependencyShaped && !/dependencies/.test(text)) {
    return undefined;
  }
  if (namesDag && /\bwith ai\b|\bai se\b|ai से/.test(text)) {
    return undefined;
  }
  // Negations first, in all three spellings: refused as
  // unknown, never read as the command they negate. Only
  // refuse when the negation is aimed at this reader; a
  // negated neighbour falls through untouched.
  if (
    (/^(?:do not|don't|dont|never)\b/.test(text) &&
      (namesDag || dependencyShaped)) ||
    /\b(?:dag|airflow)(?: dag)?(?: ke| ka| ki| ko)? (?:mat|nahi|nahin) (?:samjhao|batao|dikhao)\b/.test(
      text,
    ) ||
    /\b(?:dag|airflow) ke tasks (?:mat|nahi|nahin) (?:batao|dikhao)\b/.test(
      text,
    ) ||
    /\btask (?:ke baad|ke pehle|se pehle) (?:mat|nahi|nahin) batao\b/.test(
      text,
    ) ||
    ((namesDag || /\btask\b/.test(text)) && /मत/.test(text))
  ) {
    return { type: 'unknown', raw };
  }

  if (EXPLAIN_EN.has(text)) {
    return { type: 'explainAirflowDag', language: 'en' };
  }
  if (LIST_EN.has(text)) {
    return { type: 'listAirflowDagTasks', language: 'en' };
  }
  if (EXPLAIN_HI.has(text)) {
    return { type: 'explainAirflowDag', language: 'hi' };
  }
  if (LIST_HI.has(text)) {
    return { type: 'listAirflowDagTasks', language: 'hi' };
  }
  for (const { pattern, direction, language } of DEPENDENCY_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) {
      continue;
    }
    const task = usableTaskName(match[1]);
    if (task) {
      return {
        type: 'airflowTaskDependencies',
        task,
        direction,
        language,
      };
    }
  }
  return undefined;
}
