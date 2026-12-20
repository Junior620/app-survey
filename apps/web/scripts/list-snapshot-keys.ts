/** Prints every question of the built-in snapshots: questionnaire, version, section path, key, type. */
import { builtInSnapshots } from '../src/survey/versionRegistry';
import type { SectionDefinition } from '@appsurvey/shared';

for (const snap of builtInSnapshots()) {
  let count = 0;
  const walk = (sections: SectionDefinition[], path: string) => {
    for (const s of sections) {
      const p = s.repeat ? `${path}${s.repeat.rosterKey}[]/` : path;
      for (const q of s.questions) {
        count++;
        console.log([snap.questionnaireId, snap.versionNumber, p || '/', q.stableKey, q.type, q.required ? 'req' : '', typeof q.label === 'string' ? q.label : q.label.fr].join('\t'));
      }
      if (s.sections) walk(s.sections, p);
    }
  };
  walk(snap.sections, '');
  console.error(`${snap.questionnaireId} v${snap.versionNumber}: ${count} questions`);
}
