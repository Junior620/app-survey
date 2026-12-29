import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canStartSurvey,
  withoutConsentPhones,
  consentRowFor,
  PLANTER_CONSENT_SCOPE,
  consentListPhase,
  EMPTY_CONSENT,
  nextConsentStep,
  resolveConsentStep,
  type ConsentSnapshot,
} from './consentPolicy';
import {
  LEGACY_NO_PHONE,
  LEGACY_REFUSED_PHONE,
  normalizeCameroonMobile,
  phoneStatusToLegacyValue,
} from './phoneConsent';

function snap(partial: Partial<ConsentSnapshot>): ConsentSnapshot {
  return { ...EMPTY_CONSENT, ...partial };
}

const ready = snap({
  presentedConfirmed: true,
  respondentName: 'Jean Mbarga',
  status: 'accepted',
  respondentPhoneStatus: 'provided',
  respondentPhone: '+237677123456',
  otherHouseholdPhoneStatus: 'provided',
  otherHouseholdPhone: '+237699123456',
  hasSignature: true,
  hasPhoto: true,
});

describe('phone consent', () => {
  it('accepts a Cameroon mobile with or without +237', () => {
    assert.equal(normalizeCameroonMobile('6 77 12 34 56'), '+237677123456');
    assert.equal(normalizeCameroonMobile('+237677123456'), '+237677123456');
    assert.equal(normalizeCameroonMobile('00237677123456'), '+237677123456');
  });

  it('rejects landlines and legacy placeholder codes', () => {
    assert.equal(normalizeCameroonMobile('222123456'), null);
    assert.equal(normalizeCameroonMobile('00 00 00 00 00'), null);
    assert.equal(normalizeCameroonMobile('99 99 99 99 99'), null);
  });

  it('maps phone status to legacy export codes without storing them', () => {
    assert.equal(phoneStatusToLegacyValue('no_phone'), LEGACY_NO_PHONE);
    assert.equal(phoneStatusToLegacyValue('no_other_phone'), LEGACY_NO_PHONE);
    assert.equal(phoneStatusToLegacyValue('refused'), LEGACY_REFUSED_PHONE);
    assert.equal(phoneStatusToLegacyValue('provided', '677123456'), '+237677123456');
  });
});

describe('consent sequence', () => {
  it('case A: provided phones, signature and photo can start', () => {
    assert.equal(canStartSurvey(ready), true);
    assert.equal(resolveConsentStep(ready), 'ready');
  });

  it('case B: no phone still completes contact', () => {
    const snapshot = snap({
      ...ready,
      respondentPhoneStatus: 'no_phone',
      respondentPhone: null,
    });
    assert.equal(resolveConsentStep(snapshot), 'ready');
  });

  it('case C: refused phone still completes contact', () => {
    const snapshot = snap({
      ...ready,
      respondentPhoneStatus: 'refused',
      respondentPhone: null,
      otherHouseholdPhoneStatus: 'refused',
      otherHouseholdPhone: null,
    });
    assert.equal(canStartSurvey(snapshot), true);
  });

  it('case D: decline stops before the questionnaire', () => {
    const snapshot = snap({
      presentedConfirmed: true,
      respondentName: 'Jean Mbarga',
      status: 'declined',
    });
    assert.equal(resolveConsentStep(snapshot), 'declined');
    assert.equal(canStartSurvey(snapshot), false);
    assert.equal(consentListPhase(snapshot, 'todo'), 'declined');
  });

  it('case E: the photo is offered after the signature but never blocks', () => {
    const snapshot = snap({ ...ready, hasPhoto: false });
    assert.equal(nextConsentStep('signature'), 'photo');
    assert.equal(nextConsentStep('photo'), 'recap');
    assert.equal(resolveConsentStep(snapshot), 'ready');
    assert.equal(canStartSurvey(snapshot), true);
    assert.equal(consentListPhase(snapshot, 'todo'), 'todo');
  });

  it('a missing signature still blocks, with or without a photo', () => {
    const snapshot = snap({ ...ready, hasSignature: false });
    assert.equal(resolveConsentStep(snapshot), 'signature');
    assert.equal(canStartSurvey(snapshot), false);
  });

  it('does not treat a saved yes as a refusal', () => {
    const snapshot = snap({
      presentedConfirmed: true,
      respondentName: 'Jean Mbarga',
      status: 'accepted',
    });
    // No phone step: the number is asked when the planter is registered.
    assert.equal(resolveConsentStep(snapshot), 'signature');
    assert.notEqual(snapshot.status, 'declined');
  });

  it('blocks survey-run until the name is stored', () => {
    assert.equal(
      canStartSurvey(snap({ ...ready, respondentName: '  ' })),
      false
    );
  });

  it('keeps a finished questionnaire labelled done', () => {
    assert.equal(consentListPhase(ready, 'done'), 'done');
    assert.equal(consentListPhase(ready, 'in_progress'), 'in_progress');
    assert.equal(consentListPhase(null, 'todo'), 'todo');
  });
});

describe('consentement unique par planteur', () => {
  const ready = { ...EMPTY_CONSENT, status: 'accepted' as const };
  const row = (questionnaireId: string, status: 'accepted' | 'declined' | 'in_progress', isReady = false) => ({
    questionnaireId,
    status,
    snapshot: ready,
    ready: isReady,
  });

  it('le consentement du planteur couvre tous les questionnaires', () => {
    const rows = [row('annuelle', 'in_progress'), row(PLANTER_CONSENT_SCOPE, 'accepted', true)];
    assert.equal(consentRowFor(rows, 'annuelle')?.questionnaireId, PLANTER_CONSENT_SCOPE);
    assert.equal(consentRowFor(rows, 'menage')?.questionnaireId, PLANTER_CONSENT_SCOPE);
  });

  it('un ancien consentement complet vaut pour les autres questionnaires', () => {
    const rows = [row('menage', 'accepted', true)];
    assert.equal(consentRowFor(rows, 'annuelle')?.questionnaireId, 'menage');
  });

  it('un ancien refus reste limité à son questionnaire', () => {
    const rows = [row('menage', 'declined'), row('annuelle', 'accepted', true)];
    assert.equal(consentRowFor(rows, 'menage')?.status, 'declined');
    assert.equal(consentRowFor(rows, 'education')?.questionnaireId, 'annuelle');
    assert.equal(consentRowFor([], 'menage'), null);
  });
});

describe('consentement partagé entre agents du site', () => {
  it('les numéros ne quittent pas la copie privée, les statuts oui', () => {
    const shared = withoutConsentPhones({
      planteurId: 'p1',
      status: 'accepted',
      respondentPhoneStatus: 'provided',
      respondentPhone: '+237677123456',
      otherHouseholdPhoneStatus: 'provided',
      otherHouseholdPhone: '+237699000000',
    });
    assert.equal('respondentPhone' in shared, false);
    assert.equal('otherHouseholdPhone' in shared, false);
    assert.equal(shared.respondentPhoneStatus, 'provided');
  });

  it('un consentement reçu sans numéro reste complet pour l’autre agent', () => {
    const pulled: ConsentSnapshot = {
      ...EMPTY_CONSENT,
      presentedConfirmed: true,
      respondentName: 'Awa',
      status: 'accepted',
      respondentPhoneStatus: 'provided',
      respondentPhone: null,
      otherHouseholdPhoneStatus: 'provided',
      otherHouseholdPhone: null,
      hasSignature: true,
      hasPhoto: true,
    };
    assert.equal(canStartSurvey(pulled), true);
    // Phones are no longer part of the consent: an accepted, signed, photographed consent is enough.
    assert.equal(canStartSurvey({ ...pulled, respondentPhoneStatus: null, otherHouseholdPhoneStatus: null }), true);
  });
});
