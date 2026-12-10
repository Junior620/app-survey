import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planterTasks } from './planterTasks';

describe('tâches du planteur', () => {
  it('coche ce qui est fait et compte la progression', () => {
    const { tasks, done, total } = planterTasks({
      consentStep: 'ready',
      hasHouseholdLocation: false,
      surveys: [
        { title: 'Enquête ménage', phase: 'done' },
        { title: 'Travail des enfants', phase: 'in_progress' },
        { title: 'Scolarisation', phase: 'todo' },
      ],
      parcels: [
        { id: 'p1', label: 'P1', mappingStatus: 'contour_complete' },
        { id: 'p2', label: 'P2', mappingStatus: 'not_started' },
      ],
    });
    assert.deepEqual(
      tasks.map((task) => [task.title, task.state]),
      [
        ['Consentement', 'done'],
        ['Emplacement du ménage', 'todo'],
        ['Enquête ménage', 'done'],
        ['Travail des enfants', 'in_progress'],
        ['Scolarisation', 'todo'],
        ['Cartographie P1', 'done'],
        ['Cartographie P2', 'todo'],
      ]
    );
    assert.equal(done, 3);
    assert.equal(total, 7);
  });

  it('un refus n’est compté ni fait ni à faire', () => {
    const { tasks, done, total } = planterTasks({
      consentStep: 'declined',
      hasHouseholdLocation: true,
      surveys: [{ title: 'Enquête ménage', phase: 'declined' }],
      parcels: [],
    });
    assert.deepEqual(tasks.map((task) => task.state), ['declined', 'done', 'declined']);
    assert.equal(done, 1);
    assert.equal(total, 1);
  });
});
