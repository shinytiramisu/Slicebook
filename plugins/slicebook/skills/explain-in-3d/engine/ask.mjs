// The question put to the notebook. The notebook reads the source and writes the lesson, so Claude does not have to.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const LIMIT = 10000; // the notebook takes questions of up to 10,000 characters

export function lessonQuestion({ focus = '', language = '', problem = '' } = {}) {
  const format = readFileSync(resolve(here, 'lesson-format.md'), 'utf8');
  const head = [
    'Write a 3D lesson that explains how the subject of these sources works. Use only facts from the sources.',
    focus && `Focus on: ${focus.replace(/\s+/g, ' ').slice(0, 600)}`,
    language && `Write every title, label and sentence in ${language.slice(0, 40)}, and set "lang" to its two-letter code.`,
    'Reply with the JSON object only: no introduction, no citations, no comments, no code fence. It must follow this format.',
    problem && `Your last reply could not be used: ${problem.slice(0, 400)}`,
  ].filter(Boolean).join('\n');
  return `${head}\n\n${format}`.slice(0, LIMIT);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(lessonQuestion({ focus: process.argv.slice(2).join(' ') }) + '\n');
