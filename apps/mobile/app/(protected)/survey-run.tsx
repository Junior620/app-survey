import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { canActOnSiteNow } from '../../src/data/siteAccess';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  PrimaryButton,
  SecondaryButton,
  ErrorState,
  LocalSaveIndicator,
  ReadOnlyBanner,
  type LocalSaveState,
  KeyboardAwareScrollView,
} from '../../src/components/common';
import { colors, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import {
  describeLocalVersions,
  getLatestPublishedDefinition,
  getPublishedDefinition,
  getSurveyResponse,
  listResponsesForTarget,
  saveSurveyResponse,
} from '../../src/data';
import type { QuestionnaireDefinitionSnapshot, SurveyAnswerMap } from '@appsurvey/shared';
import {
  resolveLocalized,
  roleHasPermission,
  collectSnapshotLocalizedFields,
  measureQuestionnaireTranslationCompleteness,
} from '@appsurvey/shared';
import { useLocaleStore } from '../../src/stores/useLocaleStore';
import { useTranslation } from 'react-i18next';
import { SurveyRenderer } from '../../src/survey/SurveyRenderer';
import { SurveyTreeForm } from '../../src/survey/SurveyTreeForm';
import { collectBlockingMessages } from '../../src/survey/ruleEngine';
import {
  emptyResponseTree,
  projectActiveAnswers,
  treeFromPayload,
  type ResponseTree,
} from '../../src/survey/responseTree';
import {
  findUnsupportedTypes,
  pruneHiddenAnswers,
  validateAnswers,
} from '../../src/survey/surveyEngine';
import { submitSurveyWithClmrs, labelRule } from '../../src/clmrs';
import { DETECTION_STATUS_LABELS, SEVERITY_LABELS } from '../../src/clmrs/labels';
import { promptUnsavedExit, Routes, useSmartBack } from '../../src/navigation';
import { CONSENT_POLICY } from '../../src/survey/consentPolicy';
import { hasValidAcceptedConsent } from '../../src/data/repositories/surveyConsentsRepository';
import {
  EDUCATION_QUESTIONNAIRE_ID,
  HOUSEHOLD_QUESTIONNAIRE_ID,
  HOUSEHOLD_VERSION,
  PLANTER_SEEDED_VERSION,
  CHILDREN_ONLY_VERSION,
} from '../../src/survey/household/householdSurvey';
import { CHILD_LABOUR_QUESTIONNAIRE_ID } from '../../src/survey/household/childLabourSurvey';
import {
  alignChildLabourRoster,
  alignSchoolChildrenRoster,
  educationLinksForHousehold,
  householdMembers,
  selectHouseholdSource,
  usesHouseholdMembers,
} from '../../src/survey/household/householdLink';
import { withDerivedSignals } from '../../src/survey/household/householdSignals';
import {
  prefillPlanterEducation,
  prefillPlanterHousehold,
  seedPlanterRespondent,
} from '../../src/survey/household/planterRespondent';
import { getPlanteurById } from '../../src/data/repositories/planteursRepository';
import { getActiveCampaign, getCampaign } from '../../src/data/repositories/campaignsRepository';
import { responseInCampaign } from '../../src/survey/campaigns';
import { ensureAnnualExploitationPublished } from '../../src/survey/annual/ensureAnnualExploitation';
import { ensureHouseholdSurveysPublished } from '../../src/survey/household/ensureHouseholdSurveys';

export default function SurveyRunScreen() {
  const { t } = useTranslation();
  const locale = useLocaleStore((s) => s.displayLocale);
  const router = useRouter();
  /** Unsaved edits since the last local save (both renderers). */
  const unsavedRef = useRef(false);
  /** Once submitted, a late autosave must not turn the response back into a draft. */
  const submittedRef = useRef(false);
  const persistDraftRef = useRef<((status: 'draft' | 'in_progress') => Promise<unknown>) | null>(null);
  const { goBack } = useSmartBack({
    // Field agents leave by hardware back all the time: save quietly instead of losing answers.
    onDirtyExit: async () => {
      if (!unsavedRef.current || submittedRef.current) return false;
      const saved = await persistDraftRef.current?.('in_progress');
      if (saved) return false;
      return promptUnsavedExit({
        isDirty: true,
        onDiscard: () => {
          unsavedRef.current = false;
          router.back();
        },
      });
    },
  });
  const params = useLocalSearchParams<{
    questionnaireId: string;
    versionNumber: string;
    siteId: string;
    responseId?: string;
    planteurId?: string;
  }>();
  const { user, profile, userRole } = useAuthStore();
  const accountId = user?.id || profile?.id || 'local-account';

  const [definition, setDefinition] = useState<QuestionnaireDefinitionSnapshot | null>(null);
  const [answers, setAnswers] = useState<SurveyAnswerMap>({});
  const [tree, setTree] = useState<ResponseTree | null>(null);
  const [linkedResponses, setLinkedResponses] = useState<
    Array<{ questionnaireId: string; responseId: string; templateVersion: number; tree: ResponseTree }>
  >([]);
  const [responseId, setResponseId] = useState<string | null>(params.responseId || null);
  const skipAutosaveRef = useRef(true);
  const treeRef = useRef<ResponseTree | null>(null);
  const definitionRef = useRef<QuestionnaireDefinitionSnapshot | null>(null);
  const responseIdRef = useRef<string | null>(params.responseId || null);
  treeRef.current = tree;
  definitionRef.current = definition;
  responseIdRef.current = responseId;
  const [showErrors, setShowErrors] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<LocalSaveState>('idle');
  const [savedAt, setSavedAt] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);
  /** A submitted survey opens for consultation; editing it is an explicit choice. */
  const [consultOnly, setConsultOnly] = useState(false);
  /** Planter's latest household response, so the education survey resumes it instead of starting another. */
  const [householdResponse, setHouseholdResponse] = useState<{ id: string; version: number } | null>(null);
  const timeLabel = () =>
    new Date().toLocaleTimeString(locale === 'en' ? 'en-GB' : 'fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });

  useFocusEffect(
    useCallback(() => {
      if (!userRole || !roleHasPermission(userRole, 'survey.write')) {
        router.replace('/(protected)/s07-access-denied' as never);
        return;
      }
      let alive = true;
      (async () => {
        setLoading(true);
        try {
          if (params.planteurId && CONSENT_POLICY.requiresConsent) {
            const accepted = await hasValidAcceptedConsent(
              accountId,
              params.planteurId,
              params.questionnaireId!
            );
            if (!alive) return;
            if (!accepted) {
              router.replace({
                pathname: Routes.surveyConsent,
                params: {
                  questionnaireId: params.questionnaireId,
                  versionNumber: params.versionNumber,
                  ...(params.siteId ? { siteId: params.siteId } : {}),
                  planteurId: params.planteurId,
                  ...(params.responseId ? { responseId: params.responseId } : {}),
                },
              } as never);
              return;
            }
          }
          const existing = params.responseId
            ? await getSurveyResponse(accountId, params.responseId)
            : null;
          const versionNumber = Number(existing?.templateVersion || params.versionNumber);
          let def = await getPublishedDefinition(accountId, params.questionnaireId!, versionNumber);
          let repairError = '';
          if (!def) {
            // Republish the built-in questionnaires (annual, household, child labour), then retry.
            try {
              await ensureAnnualExploitationPublished(accountId, params.siteId || null);
              await ensureHouseholdSurveysPublished(accountId, params.siteId || null);
            } catch (e) {
              repairError = e instanceof Error ? e.message : String(e);
            }
            def = await getPublishedDefinition(accountId, params.questionnaireId!, versionNumber);
          }
          // Still missing: open the latest published version (answers are matched by question key).
          if (!def) def = await getLatestPublishedDefinition(params.questionnaireId!);
          if (!alive) return;
          if (!def) {
            const local = await describeLocalVersions(params.questionnaireId!).catch(() => '?');
            setError(
              `Version publiée introuvable sur cet appareil.\n\nDétail : ${params.questionnaireId} v${versionNumber} — sur l’appareil : ${local}${repairError ? ` — ${repairError}` : ''}`
            );
            return;
          }
          const unsupported = findUnsupportedTypes(def);
          if (unsupported.length) {
            setError(
              `Types non supportés (${unsupported.join(', ')}). Mettez à jour l’application.`
            );
            return;
          }
          const activeCampaign = await getActiveCampaign();
          // The response's own campaign (an older response keeps its campaign), else the active one.
          const responseCampaign = existing?.campaignId
            ? await getCampaign(existing.campaignId)
            : activeCampaign;
          // Questions such as « Qui décide de la vente ? » offer the members of this campaign's household survey.
          let shown = def;
          if (
            params.planteurId &&
            !params.questionnaireId!.startsWith(HOUSEHOLD_QUESTIONNAIRE_ID) &&
            usesHouseholdMembers(def)
          ) {
            const rows = await listResponsesForTarget(accountId, params.planteurId);
            const household =
              rows
                .filter((row) => row.templateKey.startsWith(HOUSEHOLD_QUESTIONNAIRE_ID))
                .filter((row) => !responseCampaign || responseInCampaign(row, responseCampaign))
                .map((row) => treeFromPayload(row.payload as Record<string, unknown>))
                .find((tree): tree is ResponseTree => tree != null) ?? null;
            const planter = await getPlanteurById(accountId, params.planteurId);
            const members = householdMembers(
              household,
              planter
                ? { name: `${planter.prenoms} ${planter.nom}`.trim() || planter.code, age: planter.age ?? null }
                : null
            );
            if (members.length) {
              shown = { ...def, externalRosters: { hh_roster: members } } as QuestionnaireDefinitionSnapshot;
            }
          }
          if (!alive) return;
          setDefinition(
            responseCampaign && shown.referencePeriods?.refperiod
              ? {
                  ...shown,
                  referencePeriods: {
                    ...shown.referencePeriods,
                    refperiod: t('surveys.campaignPeriod', { name: responseCampaign.name }),
                  },
                }
              : shown
          );
          if (existing) setResponseId(existing.id);
          // Submitted, or on a site the agent is not assigned to: read only.
          setConsultOnly(existing?.businessStatus === 'submitted' || !canActOnSiteNow(params.siteId || null));
          if (def.answerRetention === 'inactive_branch') {
            let nextTree = treeFromPayload(existing?.payload as Record<string, unknown>) ?? emptyResponseTree();
            let links: Array<{ questionnaireId: string; responseId: string; templateVersion: number; tree: ResponseTree }> = [];
            if (params.planteurId && (def.requiresRoster || def.crossInstrumentFields?.edu)) {
              const rows = await listResponsesForTarget(accountId, params.planteurId);
              const asTree = (payload: Record<string, unknown>) => treeFromPayload(payload);
              if (def.requiresRoster) {
                const households = rows
                  .filter((row) => row.templateKey.startsWith(HOUSEHOLD_QUESTIONNAIRE_ID))
                  // Same campaign only: last year's household must not feed this year's education survey.
                  .filter((row) => !activeCampaign || responseInCampaign(row, activeCampaign))
                  .flatMap((row) => {
                    const linked = asTree(row.payload);
                    return linked
                      ? [{ responseId: row.id, templateVersion: Number(row.templateVersion), tree: linked }]
                      : [];
                  });
                setHouseholdResponse(
                  households[0]
                    ? { id: households[0].responseId, version: households[0].templateVersion }
                    : null
                );
                // Travail des enfants: only the children under 18 of the household list.
                // Scolarisation: the children of school age only (never the planter).
                const prepared = selectHouseholdSource(
                  nextTree,
                  households,
                  params.questionnaireId!.startsWith(CHILD_LABOUR_QUESTIONNAIRE_ID)
                    ? alignChildLabourRoster
                    : params.questionnaireId!.startsWith(EDUCATION_QUESTIONNAIRE_ID)
                      ? alignSchoolChildrenRoster
                      : undefined
                );
                nextTree = prepared.tree;
                // The planter's schooling comes from the planter form.
                if (params.questionnaireId!.startsWith(EDUCATION_QUESTIONNAIRE_ID)) {
                  const planter = await getPlanteurById(accountId, params.planteurId);
                  if (planter && existing?.businessStatus !== 'submitted') nextTree = prefillPlanterEducation(nextTree, planter);
                }
                if (prepared.household) {
                  links = [
                    {
                      questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
                      responseId: prepared.household.responseId,
                      templateVersion: prepared.household.templateVersion,
                      tree: prepared.household.tree,
                    },
                  ];
                }
              } else if (existing) {
                const education = rows
                  .filter((row) => row.templateKey.startsWith(EDUCATION_QUESTIONNAIRE_ID))
                  .flatMap((row) => {
                    const linked = asTree(row.payload);
                    return linked
                      ? [{ responseId: row.id, templateVersion: Number(row.templateVersion), tree: linked }]
                      : [];
                  });
                links = educationLinksForHousehold(existing.id, education);
              }
            }
            if (
              params.planteurId &&
              params.questionnaireId!.startsWith(HOUSEHOLD_QUESTIONNAIRE_ID) &&
              def.versionNumber >= PLANTER_SEEDED_VERSION &&
              def.versionNumber < CHILDREN_ONLY_VERSION
            ) {
              const planter = await getPlanteurById(accountId, params.planteurId);
              if (planter) {
                nextTree = seedPlanterRespondent(
                  nextTree,
                  `${planter.prenoms} ${planter.nom}`.trim() || planter.code
                );
                // The planter's age comes from the planter form.
                if (existing?.businessStatus !== 'submitted') nextTree = prefillPlanterHousehold(nextTree, planter);
              }
            }
            setLinkedResponses(links);
            setTree(nextTree);
          } else if (existing) {
            const { meta: _m, answers: _a, rosters: _r, ...rest } = existing.payload as SurveyAnswerMap & {
              meta?: unknown;
              answers?: unknown;
              rosters?: unknown;
            };
            setAnswers(rest);
          }
        } catch (e) {
          if (alive) setError(e instanceof Error ? e.message : 'Erreur');
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [
      accountId,
      params.planteurId,
      params.questionnaireId,
      params.responseId,
      params.siteId,
      params.versionNumber,
      router,
      userRole,
    ])
  );

  const persistDraft = async (status: 'draft' | 'in_progress') => {
    const currentDefinition = definitionRef.current;
    if (!currentDefinition || submittedRef.current) return null;
    setSaveState('saving');
    try {
      const hierarchical = currentDefinition.answerRetention === 'inactive_branch';
      const currentTree = treeRef.current;
      const saved = await saveSurveyResponse({
        accountId,
        responseId: responseIdRef.current,
        siteId: params.siteId || null,
        templateKey: params.questionnaireId!,
        templateVersion: String(currentDefinition.versionNumber),
        targetType: params.planteurId ? 'planteur' : null,
        targetId: params.planteurId ?? null,
        businessStatus: status,
        currentStep: 1,
        answers: hierarchical && currentTree ? projectActiveAnswers(currentTree) : pruneHiddenAnswers(currentDefinition, answers),
        tree: hierarchical ? currentTree : null,
      });
      setResponseId(saved.id);
      responseIdRef.current = saved.id;
      unsavedRef.current = false;
      setSavedAt(timeLabel());
      setSaveState('saved');
      return saved;
    } catch {
      setSaveState('error');
      return null;
    }
  };

  useEffect(() => {
    if (!tree || definition?.answerRetention !== 'inactive_branch') return;
    if (skipAutosaveRef.current) {
      skipAutosaveRef.current = false;
      return;
    }
    const handle = setTimeout(() => {
      void persistDraft('in_progress');
    }, 400);
    return () => clearTimeout(handle);
  }, [tree]);

  // Flat questionnaires autosave too (previously only the tree renderer did).
  persistDraftRef.current = persistDraft;
  useEffect(() => {
    if (!unsavedRef.current || definition?.answerRetention === 'inactive_branch') return;
    const handle = setTimeout(() => {
      void persistDraft('in_progress');
    }, 800);
    return () => clearTimeout(handle);
  }, [answers]);

  const runSubmit = async (consistencyConfirmed: boolean) => {
    if (!definition) return;
    setSaveState('saving');
    const hierarchical = definition.answerRetention === 'inactive_branch' && tree;
    const submittedTree =
      hierarchical && definition.category === 'menage' ? withDerivedSignals(tree) : tree;
    const pruned = hierarchical && submittedTree ? projectActiveAnswers(submittedTree) : pruneHiddenAnswers(definition, answers);
    try {
      const result = await submitSurveyWithClmrs({
        accountId,
        responseId,
        siteId: params.siteId || null,
        templateKey: params.questionnaireId!,
        templateVersion: String(definition.versionNumber),
        targetType: params.planteurId ? 'planteur' : null,
        targetId: params.planteurId ?? null,
        answers: pruned,
        meta:
          hierarchical && submittedTree
            ? {
                responseShape: 'hierarchical',
                answers: submittedTree.answers,
                rosters: submittedTree.rosters,
                ...submittedTree.meta,
              }
            : undefined,
        actorId: accountId,
        actorRole: userRole ?? null,
        consistencyConfirmed,
        skipChildDetection: definition.childDetection === 'skip',
      });

      if (!result.ok) {
        setSaveState('idle');
        const flagText = result.flags
          .map((f) => `• ${labelRule(f.messageKey)}`)
          .join('\n');
        Alert.alert(
          t('surveys.consistencyTitle'),
          t('surveys.consistencyBody', { flags: flagText }),
          [
            { text: t('surveys.fix'), style: 'cancel' },
            {
              text: t('surveys.confirmSubmit'),
              onPress: () => {
                void runSubmit(true);
              },
            },
          ]
        );
        return;
      }

      submittedRef.current = true;
      unsavedRef.current = false;
      setResponseId(result.responseId);
      setSaveState('saved');
      setSavedAt(timeLabel());

      const top = result.evaluation.children[0];
      const statusLabel = top ? DETECTION_STATUS_LABELS[top.primaryStatus] : '';
      const sevLabel = top ? SEVERITY_LABELS[top.severity] : '';

      if (result.criticalAlert) {
        Alert.alert(
          t('surveys.criticalTitle'),
          t('surveys.criticalBody', { status: statusLabel, severity: sevLabel }),
          [
            {
              text: t('surveys.viewSignal'),
              onPress: () => {
                const caseId = result.caseIds[0];
                router.push(
                  (`/(protected)/s75-pourquoi-ce-signal?caseId=${caseId ?? ''}` as never)
                );
              },
            },
            {
              text: t('surveys.remediation'),
              onPress: () => {
                const caseId = result.caseIds[0];
                router.push(
                  (`/(protected)/s76-remediation?caseId=${caseId ?? ''}` as never)
                );
              },
            },
            { text: 'OK', onPress: () => router.back() },
          ]
        );
        return;
      }

      if (result.detectionPending) {
        Alert.alert(t('surveys.pendingTitle'), t('surveys.pendingBody'), [
          { text: 'OK', onPress: () => router.back() },
        ]);
        return;
      }

      Alert.alert(
        t('surveys.savedTitle'),
        top
          ? t('surveys.savedBodyWithResult', { status: statusLabel, severity: sevLabel })
          : t('surveys.savedBody'),
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } catch (e) {
      setSaveState('error');
      Alert.alert(
        t('surveys.submitErrorTitle'),
        e instanceof Error ? e.message : t('surveys.submitError')
      );
    }
  };

  return (
    <AppScreen padding={0} backgroundColor={colors.fond} keyboardAvoiding={false}>
      <AppHeader
        title={definition ? resolveLocalized(definition.title, locale) : t('surveys.title')}
        subtitle={t('surveys.versionLocal', { version: params.versionNumber })}
        onBack={goBack}
        rightActions={<LocalSaveIndicator state={saveState} timeLabel={savedAt} />}
      />
      {loading ? (
        <ActivityIndicator color={colors.vert} style={{ marginTop: spacing.xl }} />
      ) : error || !definition ? (
        <ErrorState title={t('surveys.startError')} message={error || ''} />
      ) : (
        <KeyboardAwareScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          {(() => {
            if (locale !== 'en') return null;
            const stats = measureQuestionnaireTranslationCompleteness(
              collectSnapshotLocalizedFields(definition)
            );
            if (stats.total === 0 || stats.withEn >= stats.total) return null;
            return <Text style={styles.fallbackHint}>{t('surveys.frOnlyFallback')}</Text>;
          })()}
          {consultOnly ? (
            <>
              <ReadOnlyBanner message={t('surveys.consultBanner')} style={styles.btn} />
              <SecondaryButton
                title={t('surveys.editSubmitted')}
                onPress={() =>
                  Alert.alert(t('surveys.editSubmittedTitle'), t('surveys.editSubmittedBody'), [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('surveys.editSubmitted'), onPress: () => setConsultOnly(false) },
                  ])
                }
                style={styles.btn}
              />
            </>
          ) : null}
          {definition.instructions ? (
            <Text style={styles.instructions}>
              {resolveLocalized(definition.instructions, locale)}
            </Text>
          ) : null}
          {definition.answerRetention === 'inactive_branch' && tree ? (
            <SurveyTreeForm
              definition={definition}
              tree={tree}
              linkedResponses={linkedResponses}
              onOpenRequiredSurvey={
                definition.requiresRoster
                  ? () => {
                      router.push({
                        pathname: Routes.surveyRun,
                        params: {
                          questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID,
                          versionNumber: String(householdResponse?.version ?? HOUSEHOLD_VERSION),
                          ...(params.siteId ? { siteId: params.siteId } : {}),
                          ...(params.planteurId ? { planteurId: params.planteurId } : {}),
                          ...(householdResponse ? { responseId: householdResponse.id } : {}),
                        },
                      } as never);
                    }
                  : undefined
              }
              showErrors={showErrors}
              readOnly={consultOnly}
              onChange={(next) => {
                unsavedRef.current = true;
                setTree(next);
                setSaveState('idle');
              }}
            />
          ) : (
            <SurveyRenderer
              definition={definition}
              answers={answers}
              showErrors={showErrors}
              readOnly={consultOnly}
              onChange={(key, value) => {
                unsavedRef.current = true;
                setAnswers((prev) => ({ ...prev, [key]: value }));
                setSaveState('idle');
              }}
            />
          )}
          {consultOnly ? null : (
          <>
          <SecondaryButton
            title={t('surveys.saveDraft')}
            onPress={async () => {
              await persistDraft('in_progress');
            }}
            disabled={submitting}
            style={styles.btn}
          />
          <PrimaryButton
            title={t('surveys.submit')}
            loading={submitting}
            disabled={submitting}
            onPress={async () => {
              if (submitting) return;
              setShowErrors(true);
              if (definition.answerRetention === 'inactive_branch' && tree) {
                const issues = collectBlockingMessages(definition, tree, locale === 'en' ? 'en' : 'fr', {
                  linkedResponses,
                  externalRosters: (definition as { externalRosters?: Record<string, Array<Record<string, unknown>>> })
                    .externalRosters,
                });
                if (issues.length) {
                  Alert.alert(t('surveys.checksTitle'), issues.join('\n'));
                  return;
                }
              } else {
                const pruned = pruneHiddenAnswers(definition, answers);
                const issues = validateAnswers(definition, pruned);
                if (issues.length) {
                  Alert.alert(t('surveys.checksTitle'), issues.map((i) => i.message).join('\n'));
                  return;
                }
              }
              setSubmitting(true);
              try {
                await runSubmit(false);
              } finally {
                setSubmitting(false);
              }
            }}
            style={styles.btn}
          />
          </>
          )}
        </KeyboardAwareScrollView>
      )}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl },
  fallbackHint: {
    ...typography.presets.labelSmall,
    color: colors.attention,
    marginBottom: spacing.s,
  },
  instructions: {
    ...typography.presets.bodySmall,
    color: colors.horsLigne,
    marginBottom: spacing.m,
  },
  btn: { marginTop: spacing.s },
});
