import type {
  QuestionDefinition,
  QuestionnaireDefinitionSnapshot,
  SectionDefinition,
  SurveyAnswerValue,
} from '@appsurvey/shared';
import { resolveLocalized } from '@appsurvey/shared';
import React, { useMemo, useRef, useState } from 'react';
import {
  Image,
  type ImageSourcePropType,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { ChoiceCard, DropdownSelect, FormTextField, FormUnitField, QuestionCard, SemanticIcon } from '../components/common';

/** Up to this many answers (Oui / Non) stay as buttons; longer lists open as a drop-down list. */
const BUTTONS_UP_TO = 2;
import { useLocaleStore } from '../stores/useLocaleStore';
import { colors, radius, spacing, typography } from '../theme';
import {
  applyAnswer,
  collectUserFacing,
  contextFor,
  enablementOf,
  evaluateExpr,
  fillPlaceholders,
  isShown,
  questionSelf,
  resolveRoster,
} from './ruleEngine';
import { normalizeSpecialCode, specialAnswer, isSpecialObject } from './specialValues';
import {
  addRosterRow,
  readStored,
  renameRosterRow,
  rosterRows,
  rowPath,
  setRosterRowActivity,
  type AnswerPath,
  type ResponseTree,
} from './responseTree';
import { PLANTER_ROW_ID, answeredInPlanterForm } from './household/planterRespondent';
import { numberedLabel } from './questionNumbers';
import { randomReadingItems, type ReadingCardKind } from './readingCard';
import { SURVEY_IMAGES } from './surveyImages';

type LinkedResponses = Array<{
  questionnaireId: string;
  responseId: string;
  templateVersion: number;
  tree: ResponseTree;
}>;

type Props = {
  definition: QuestionnaireDefinitionSnapshot;
  tree: ResponseTree;
  onChange: (tree: ResponseTree) => void;
  showErrors?: boolean;
  readOnly?: boolean;
  linkedResponses?: LinkedResponses;
  onOpenRequiredSurvey?: () => void;
};

function newRowId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SurveyTreeForm({
  definition,
  tree,
  onChange,
  showErrors = false,
  readOnly = false,
  linkedResponses,
  onOpenRequiredSurvey,
}: Props) {
  const locale = useLocaleStore((s) => s.displayLocale);
  const required = definition.requiresRoster;
  const missingRoster =
    required != null &&
    rosterRows(tree, { level: 'root' }, required.rosterKey).every((row) => !row.activity.active);
  if (missingRoster && required) {
    return (
      <View style={styles.root}>
        <Text style={styles.linkedEmpty}>{required.emptyMessage}</Text>
        {onOpenRequiredSurvey ? (
          <Pressable onPress={onOpenRequiredSurvey} style={styles.addButton}>
            <Text style={styles.addLabel}>Ouvrir l’Enquête ménage</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.root}>
      {definition.sections.map((section) => (
        <SectionBlock
          key={section.id}
          section={section}
          definition={definition}
          tree={tree}
          path={{ level: 'root' }}
          onChange={onChange}
          showErrors={showErrors}
          readOnly={readOnly}
          locale={locale}
          linkedResponses={linkedResponses}
        />
      ))}
    </View>
  );
}

function SectionBlock({
  section,
  definition,
  tree,
  path,
  onChange,
  showErrors,
  readOnly,
  locale,
  parcelIndex,
  linkedResponses,
}: {
  section: SectionDefinition;
  definition: QuestionnaireDefinitionSnapshot;
  tree: ResponseTree;
  path: AnswerPath;
  onChange: (tree: ResponseTree) => void;
  showErrors: boolean;
  readOnly: boolean;
  locale: 'fr' | 'en';
  parcelIndex?: number;
  linkedResponses?: LinkedResponses;
}) {
  if (section.enablement) {
    const gate = evaluateExpr(section.enablement, contextFor(definition, tree, path, null, { linkedResponses }));
    if (!isShown(gate)) return null;
  }

  if (section.repeat) {
    const rows = rosterRows(tree, path, section.repeat.rosterKey).filter((row) => row.activity.active);
    const kicker =
      section.repeat.contextLabel ??
      (section.repeat.rosterKey === 'parcel_roster' ? 'PARCELLE' : section.repeat.rosterKey === 'crop_roster' ? 'CULTURE' : '');
    return (
      <>
        {rows.map((row, index) => {
          const next = rowPath(path, section.repeat!.rosterKey, row.rowId);
          const title =
            section.repeat!.rosterKey === 'parcel_roster'
              ? row.sourceValue || `Parcelle ${index + 1}`
              : section.repeat!.rosterKey === 'crop_roster'
                ? cropLabel(definition, row.rowId, locale)
                : optionLabel(definition, section.repeat!.sourceQuestionKey, row.rowId, locale) || row.sourceValue;
          const detailKey = section.repeat!.contextDetailKey;
          const detail = detailKey ? linkedDetail(tree, linkedResponses, next, detailKey) : '';
          return (
            <View key={row.rowId} style={styles.roster}>
              {kicker ? <Text style={styles.contextKicker}>{kicker}</Text> : null}
              <Text style={styles.contextTitle}>{title}</Text>
              {detail ? <Text style={styles.contextMeta}>{detailKey === 'age' ? `Âge : ${detail} ans` : detail}</Text> : null}
              {section.repeat!.rosterKey === 'parcel_roster' ? (
                <Text style={styles.contextMeta}>Parcelle {index + 1}</Text>
              ) : null}
              <SectionBody
                section={section}
                definition={definition}
                tree={tree}
                path={next}
                onChange={onChange}
                showErrors={showErrors}
                readOnly={readOnly}
                locale={locale}
                parcelIndex={section.repeat!.rosterKey === 'parcel_roster' ? index : parcelIndex}
                linkedResponses={linkedResponses}
              />
            </View>
          );
        })}
      </>
    );
  }

  return (
    <SectionBody
      section={section}
      definition={definition}
      tree={tree}
      path={path}
      onChange={onChange}
      showErrors={showErrors}
      readOnly={readOnly}
      locale={locale}
      parcelIndex={parcelIndex}
      linkedResponses={linkedResponses}
    />
  );
}

function SectionBody(props: {
  section: SectionDefinition;
  definition: QuestionnaireDefinitionSnapshot;
  tree: ResponseTree;
  path: AnswerPath;
  onChange: (tree: ResponseTree) => void;
  showErrors: boolean;
  readOnly: boolean;
  locale: 'fr' | 'en';
  parcelIndex?: number;
  linkedResponses?: LinkedResponses;
}) {
  const { section, definition, tree, path, locale, linkedResponses } = props;
  const questions = section.questions.filter((question) => {
    const self = questionSelf(question, tree, path, definition);
    // Already given in the planter form (age, schooling): not asked again.
    if (answeredInPlanterForm(path, question.stableKey, self)) return false;
    const result = enablementOf(question, contextFor(definition, tree, path, self, { linkedResponses }));
    return isShown(result);
  });
  const children = section.sections ?? [];
  if (!questions.length && !children.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{resolveLocalized(section.title, locale)}</Text>
      {questions.map((question) => (
        <QuestionBlock key={question.id} question={question} {...props} />
      ))}
      {children.map((child) => (
        <SectionBlock key={child.id} {...props} section={child} />
      ))}
    </View>
  );
}

function QuestionBlock({
  question,
  definition,
  tree,
  path,
  onChange,
  showErrors,
  readOnly,
  locale,
  linkedResponses,
}: {
  question: QuestionDefinition;
  definition: QuestionnaireDefinitionSnapshot;
  tree: ResponseTree;
  path: AnswerPath;
  onChange: (tree: ResponseTree) => void;
  showErrors: boolean;
  readOnly: boolean;
  locale: 'fr' | 'en';
  linkedResponses?: LinkedResponses;
}) {
  const self = questionSelf(question, tree, path, definition);
  const label = fillPlaceholders(
    resolveLocalized(question.label, locale),
    definition,
    tree,
    path,
    question.referencePeriodKey,
    locale
  );
  const help = question.help
    ? fillPlaceholders(resolveLocalized(question.help, locale), definition, tree, path, question.referencePeriodKey, locale)
    : undefined;
  const validation = collectUserFacing(definition, tree, path, question, 'validationRules', locale, { linkedResponses });
  const warning = collectUserFacing(definition, tree, path, question, 'warningRules', locale, { linkedResponses });
  const showValidation = validation.length > 0 && (showErrors || !isEmpty(self));
  const errorMessage = showValidation ? validation[0] : undefined;

  return (
    <QuestionCard
      title={numberedLabel(definition, question.stableKey, label)}
      required={question.required}
      helpText={help}
      errorMessage={errorMessage}
      warningMessage={warning[0]}
      status={errorMessage ? 'error' : warning[0] ? 'warning' : undefined}
    >
      {question.config?.readingCard ? <ReadingCard kind={question.config.readingCard} /> : null}
      {question.type === 'list' ? (
        <RosterListEditor
          definition={definition}
          questionKey={question.stableKey}
          tree={tree}
          onChange={onChange}
          readOnly={readOnly}
        />
      ) : null}
      {question.type === 'short_text' || question.type === 'long_text' ? (
        <FormTextField
          value={typeof self === 'string' ? self : ''}
          onChangeText={(text) => onChange(applyAnswer(definition, tree, path, question.stableKey, text))}
          editable={!readOnly}
          multiline={question.type === 'long_text'}
        />
      ) : null}
      {question.type === 'integer' || question.type === 'decimal' ? (
        <NumberField
          question={question}
          value={self}
          readOnly={readOnly}
          locale={locale}
          onValue={(value) => onChange(applyAnswer(definition, tree, path, question.stableKey, value))}
        />
      ) : null}
      {question.type === 'single_choice' ? (
        <View style={styles.stack}>
          {question.options.length <= BUTTONS_UP_TO ? (
            <ChoiceCard
              selectedValue={typeof self === 'string' ? self : null}
              onSelect={(value) => {
                if (!readOnly) onChange(applyAnswer(definition, tree, path, question.stableKey, value));
              }}
              choices={question.options.map((option) => ({
                value: option.stableKey,
                text: resolveLocalized(option.label, locale),
              }))}
            />
          ) : (
            <DropdownSelect
              title={label}
              value={typeof self === 'string' ? self : null}
              onSelect={(value) => onChange(applyAnswer(definition, tree, path, question.stableKey, value))}
              options={question.options.map((option) => ({
                value: option.stableKey,
                label: resolveLocalized(option.label, locale),
              }))}
              disabled={readOnly}
            />
          )}
          <SpecialValueButtons
            question={question}
            value={self}
            readOnly={readOnly}
            locale={locale}
            onValue={(value) => onChange(applyAnswer(definition, tree, path, question.stableKey, value))}
          />
        </View>
      ) : null}
      {question.type === 'multi_choice' && question.optionSource ? (
        <LinkedMulti
          title={label}
          question={question}
          definition={definition}
          selected={Array.isArray(self) ? self.map(String) : []}
          readOnly={readOnly}
          onChange={(codes) => onChange(applyAnswer(definition, tree, path, question.stableKey, codes))}
        />
      ) : null}
      {question.type === 'multi_choice' && !question.optionSource && question.config?.optionImages ? (
        <PhotoMultiSelect
          question={question}
          selected={Array.isArray(self) ? self.map(String) : []}
          locale={locale}
          readOnly={readOnly}
          onChange={(codes) => onChange(applyAnswer(definition, tree, path, question.stableKey, codes))}
        />
      ) : null}
      {question.type === 'multi_choice' && !question.optionSource && !question.config?.optionImages ? (
        <MultiSelect
          title={label}
          question={question}
          selected={Array.isArray(self) ? self.map(String) : []}
          locale={locale}
          readOnly={readOnly}
          onChange={(codes) => onChange(applyAnswer(definition, tree, path, question.stableKey, codes))}
        />
      ) : null}
      {question.type === 'linked_single_choice' ? (
        <LinkedSelect
          title={label}
          question={question}
          definition={definition}
          tree={tree}
          path={path}
          linkedResponses={linkedResponses}
          value={typeof self === 'string' ? self : null}
          readOnly={readOnly}
          onSelect={(code) => onChange(applyAnswer(definition, tree, path, question.stableKey, code))}
        />
      ) : null}
    </QuestionCard>
  );
}

/** Big letters or digits drawn at random, shown to the child to read (G1, G5). */
function ReadingCard({ kind }: { kind: ReadingCardKind }) {
  const [items, setItems] = useState(() => randomReadingItems(kind));
  return (
    <View style={styles.readingCard} accessible accessibilityLabel={`À lire : ${items.join(', ')}`}>
      <Text style={styles.readingHint}>Montrez l’écran à l’enfant :</Text>
      <View style={styles.readingRow}>
        {items.map((item, index) => (
          <Text key={`${item}-${index}`} style={styles.readingItem}>
            {item}
          </Text>
        ))}
      </View>
      <Pressable onPress={() => setItems(randomReadingItems(kind))} hitSlop={8} accessibilityRole="button">
        <Text style={styles.textButtonLabel}>{kind === 'letters' ? 'Autres lettres' : 'Autres chiffres'}</Text>
      </Pressable>
    </View>
  );
}

function findQuestionConfig(definition: QuestionnaireDefinitionSnapshot, stableKey: string) {
  let found: QuestionDefinition['config'] | null = null;
  const visit = (section: SectionDefinition) => {
    const q = section.questions.find((item) => item.stableKey === stableKey);
    if (q) found = q.config;
    section.sections?.forEach(visit);
  };
  definition.sections.forEach(visit);
  return found as QuestionDefinition['config'] | null;
}

function listRosterKey(definition: QuestionnaireDefinitionSnapshot, stableKey: string): string {
  let found = 'parcel_roster';
  const visit = (section: SectionDefinition) => {
    if (section.repeat?.sourceQuestionKey === stableKey) found = section.repeat.rosterKey;
    section.sections?.forEach(visit);
  };
  definition.sections.forEach(visit);
  return found;
}

function linkedDetail(
  tree: ResponseTree,
  links: LinkedResponses | undefined,
  path: AnswerPath,
  key: string
): string {
  const local = readStored(tree, path, key);
  if (local?.activity.active && local.value != null && local.value !== '') return String(local.value);
  for (const link of links ?? []) {
    const stored = readStored(link.tree, path, key);
    if (stored?.activity.active && stored.value != null && stored.value !== '') return String(stored.value);
  }
  return '';
}

function RosterListEditor({
  definition,
  questionKey,
  tree,
  onChange,
  readOnly,
}: {
  definition: QuestionnaireDefinitionSnapshot;
  questionKey: string;
  tree: ResponseTree;
  onChange: (tree: ResponseTree) => void;
  readOnly: boolean;
}) {
  const rosterKey = listRosterKey(definition, questionKey);
  /** The number of rows follows another answer (« Combien d’enfants ? »): no add / remove here. */
  const counted = !!findQuestionConfig(definition, questionKey)?.countFrom;
  const member = rosterKey === 'hh_roster';
  const worker = rosterKey === 'worker_roster';
  const rows = rosterRows(tree, { level: 'root' }, rosterKey);
  const active = rows.filter((row) => row.activity.active);
  const inactive = rows.filter((row) => !row.activity.active);
  return (
    <View style={styles.stack}>
      {active.map((row, index) => {
        // The planter is the household respondent: their row comes from the planter record.
        const planter = member && row.rowId === PLANTER_ROW_ID;
        return (
        <View key={row.rowId} style={styles.listRow}>
          <Text style={styles.listIndex}>
            {planter
              ? 'Planteur (répondant)'
              : member
                ? counted
                  ? `Enfant ${index + 1}`
                  : `Membre ${index + 1}`
                : worker
                  ? `Travailleur ${index + 1}`
                  : `Parcelle ${index + 1}`}
          </Text>
          <TextInput
            value={row.sourceValue}
            editable={!readOnly && !planter}
            onChangeText={(text) => onChange(renameRosterRow(tree, rosterKey, row.rowId, text))}
            placeholder={member ? 'Prénom' : worker ? 'Nom du travailleur' : 'Nom de la parcelle'}
            placeholderTextColor={colors.horsLigne}
            style={styles.listInput}
          />
          {readOnly || planter || counted ? null : (
            <Pressable onPress={() => onChange(setRosterRowActivity(tree, rosterKey, row.rowId, false))} style={styles.textButton}>
              <Text style={styles.textButtonLabel}>Retirer</Text>
            </Pressable>
          )}
        </View>
        );
      })}
      {readOnly || counted ? null : (
        <Pressable onPress={() => onChange(addRosterRow(tree, rosterKey, newRowId(), ''))} style={styles.addButton}>
          <Text style={styles.addLabel}>
            {member ? 'Ajouter un membre' : worker ? 'Ajouter un travailleur' : 'Ajouter une parcelle'}
          </Text>
        </Pressable>
      )}
      {(counted ? [] : inactive).map((row) => (
        <Pressable
          key={row.rowId}
          onPress={() => onChange(setRosterRowActivity(tree, rosterKey, row.rowId, true))}
          style={styles.restore}
        >
          <Text style={styles.restoreText}>
            Rétablir {row.sourceValue || (member ? 'ce membre' : worker ? 'ce travailleur' : 'cette parcelle')}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function NumberField({
  question,
  value,
  onValue,
  readOnly,
  locale,
}: {
  question: QuestionDefinition;
  value: SurveyAnswerValue;
  onValue: (value: SurveyAnswerValue) => void;
  readOnly: boolean;
  locale: 'fr' | 'en';
}) {
  const specials = question.specialValues ?? [];
  const selected = specials.find((item) => specialSelected(value, item.code));
  const shown = selected || value == null ? '' : String(value);
  return (
    <View style={styles.stack}>
      <FormUnitField
        label="Valeur"
        value={shown}
        numeric={question.type === 'integer' ? 'integer' : 'decimal'}
        unit={question.config.unit || ''}
        editable={!readOnly && !selected}
        onChangeText={(_display, normalized) => {
          if (!normalized.trim()) {
            onValue(null);
            return;
          }
          const parsed = question.type === 'integer' ? parseInt(normalized, 10) : Number(normalized);
          onValue(Number.isNaN(parsed) ? null : parsed);
        }}
      />
      <SpecialValueButtons
        question={question}
        value={value}
        readOnly={readOnly}
        locale={locale}
        onValue={onValue}
      />
    </View>
  );
}

function specialSelected(value: SurveyAnswerValue, code: number | string): boolean {
  const expected = normalizeSpecialCode(code);
  if (isSpecialObject(value)) return value.code === expected;
  return typeof value === 'number' && normalizeSpecialCode(value) === expected;
}

function SpecialValueButtons({
  question,
  value,
  onValue,
  readOnly,
  locale,
}: {
  question: QuestionDefinition;
  value: SurveyAnswerValue;
  onValue: (value: SurveyAnswerValue) => void;
  readOnly: boolean;
  locale: 'fr' | 'en';
}) {
  const specials = question.specialValues ?? [];
  if (!specials.length) return null;
  return (
    <>
      {specials.map((item) => {
        const on = specialSelected(value, item.code);
        return (
          <Pressable
            key={normalizeSpecialCode(item.code)}
            disabled={readOnly}
            onPress={() => onValue(on ? null : specialAnswer(item.code))}
            style={[styles.unknown, on && styles.unknownOn]}
          >
            <Text style={[styles.unknownText, on && styles.unknownTextOn]}>
              {resolveLocalized(item.label, locale)}
            </Text>
          </Pressable>
        );
      })}
    </>
  );
}

function MultiSelect({
  question,
  selected,
  onChange,
  readOnly,
  locale,
  title,
}: {
  question: QuestionDefinition;
  selected: string[];
  onChange: (codes: string[]) => void;
  readOnly: boolean;
  locale: 'fr' | 'en';
  title?: string;
}) {
  const options = useMemo(
    () =>
      question.options.map((option) => ({
        value: option.stableKey,
        label: resolveLocalized(option.label, locale),
        exclusive: option.isExclusive === true,
      })),
    [locale, question.options]
  );
  return (
    <DropdownSelect
      multiple
      title={title}
      options={options}
      selected={selected}
      onChangeMulti={onChange}
      maxSelections={question.validation.maxSelections}
      disabled={readOnly}
    />
  );
}

/** Multi choice shown as photo cards: the respondent points at what they recognise. */
function PhotoMultiSelect({
  question,
  selected,
  onChange,
  readOnly,
  locale,
}: {
  question: QuestionDefinition;
  selected: string[];
  onChange: (codes: string[]) => void;
  readOnly: boolean;
  locale: 'fr' | 'en';
}) {
  const images = question.config?.optionImages ?? {};
  /** Photo opened full screen: the pictures of one answer and the one touched. */
  const [viewer, setViewer] = useState<{ title: string; pictures: ImageSourcePropType[]; index: number } | null>(null);
  const toggle = (code: string, exclusive: boolean) => {
    if (readOnly) return;
    if (selected.includes(code)) {
      onChange(selected.filter((c) => c !== code));
      return;
    }
    const exclusiveCodes = question.options.filter((o) => o.isExclusive).map((o) => o.stableKey);
    onChange(exclusive ? [code] : [...selected.filter((c) => !exclusiveCodes.includes(c)), code]);
  };
  return (
    <View style={styles.photoList}>
      {question.options.map((option) => {
        const code = option.stableKey;
        const on = selected.includes(code);
        const label = resolveLocalized(option.label, locale);
        const pictures = (images[code] ?? []).map((name) => SURVEY_IMAGES[name]).filter(Boolean);
        return (
          <Pressable
            key={code}
            onPress={() => toggle(code, option.isExclusive === true)}
            disabled={readOnly}
            style={[styles.photoCard, on && styles.photoCardOn]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: readOnly }}
            accessibilityLabel={label}
          >
            {pictures.length ? (
              <View style={styles.photoRow}>
                {pictures.map((src, i) => (
                  <Pressable
                    key={i}
                    style={styles.photo}
                    onPress={() => setViewer({ title: label, pictures, index: i })}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={`Agrandir la photo : ${label}`}
                  >
                    <Image source={src} style={styles.photoImage} resizeMode="cover" />
                    <View style={styles.zoomBadge}>
                      <SemanticIcon name="zoomIn" size={18} color={colors.blanc} />
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.photoLabelRow}>
              <SemanticIcon
                name={on ? 'checkboxOn' : 'checkboxOff'}
                size={22}
                color={on ? colors.vert : colors.texteSecondaire}
              />
              <Text style={[styles.photoLabel, on && styles.photoLabelOn]}>{label}</Text>
            </View>
          </Pressable>
        );
      })}
      {viewer ? <PhotoViewer {...viewer} onClose={() => setViewer(null)} /> : null}
    </View>
  );
}

/** Full-screen photo: swipe between the pictures of the answer, touch « Fermer » to go back. */
function PhotoViewer({
  title,
  pictures,
  index,
  onClose,
}: {
  title: string;
  pictures: ImageSourcePropType[];
  index: number;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const [current, setCurrent] = useState(index);
  const pager = useRef<ScrollView>(null);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.viewer}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          ref={pager}
          // Open on the photo touched (contentOffset alone is not reliable on Android).
          onLayout={() => pager.current?.scrollTo({ x: index * width, animated: false })}
          onMomentumScrollEnd={(e) => setCurrent(Math.round(e.nativeEvent.contentOffset.x / width))}
        >
          {pictures.map((src, i) => (
            <Image key={i} source={src} style={{ width, height }} resizeMode="contain" accessibilityLabel={title} />
          ))}
        </ScrollView>
        <View style={styles.viewerBar}>
          <Text style={styles.viewerTitle} numberOfLines={2}>
            {title}
            {pictures.length > 1 ? ` · ${current + 1} / ${pictures.length}` : ''}
          </Text>
          <Pressable onPress={onClose} style={styles.viewerClose} accessibilityRole="button" accessibilityLabel="Fermer la photo">
            <SemanticIcon name="close" size={22} color={colors.blanc} />
            <Text style={styles.viewerCloseText}>Fermer</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function LinkedMulti({
  question,
  definition,
  selected,
  onChange,
  readOnly,
  title,
}: {
  question: QuestionDefinition;
  definition: QuestionnaireDefinitionSnapshot;
  selected: string[];
  onChange: (codes: string[]) => void;
  readOnly: boolean;
  title?: string;
}) {
  const rosterKey = question.optionSource?.rosterKey ?? 'hh_roster';
  const members = (definition as QuestionnaireDefinitionSnapshot & {
    externalRosters?: Record<string, Array<Record<string, unknown>>>;
  }).externalRosters?.[rosterKey] ?? [];
  if (!members.length) {
    return (
      <Text style={styles.linkedEmpty}>
        Aucun membre admissible n’est disponible sur cet appareil.
      </Text>
    );
  }
  return (
    <DropdownSelect
      multiple
      title={title}
      options={members.map((member) => {
        const code = String(member.member_code ?? '');
        return { value: code, label: String(member.display_name ?? '') || code };
      })}
      selected={selected}
      onChangeMulti={onChange}
      disabled={readOnly}
    />
  );
}

function LinkedSelect({
  question,
  definition,
  tree,
  path,
  linkedResponses,
  value,
  onSelect,
  readOnly,
  title,
}: {
  question: QuestionDefinition;
  definition: QuestionnaireDefinitionSnapshot;
  tree: ResponseTree;
  path: AnswerPath;
  linkedResponses?: LinkedResponses;
  value: string | null;
  onSelect: (code: string) => void;
  readOnly: boolean;
  title?: string;
}) {
  const source = question.optionSource ?? { type: 'roster' as const, rosterKey: 'hh_roster' };
  const external =
    (definition as QuestionnaireDefinitionSnapshot & {
      externalRosters?: Record<string, Array<Record<string, unknown>>>;
    }).externalRosters?.[source.rosterKey] ?? [];
  const options = resolveRoster({ tree, source, linkedResponses, externalMembers: external });
  const eligible = options.filter((option) => {
    if (!question.optionFilter) return true;
    const result = evaluateExpr(
      question.optionFilter,
      contextFor(definition, tree, path, value, {
        externalRosters: { [source.rosterKey]: external },
        optionCode: option.code,
        linkedResponses,
      })
    );
    return isShown(result);
  });
  if (!eligible.length) {
    return (
      <Text style={styles.linkedEmpty}>
        Aucun membre admissible n’est disponible sur cet appareil.
      </Text>
    );
  }
  const choices = eligible.map((option) => ({ value: option.code, label: option.label || option.code }));
  if (choices.length <= BUTTONS_UP_TO) {
    return (
      <ChoiceCard
        selectedValue={value}
        onSelect={(code) => {
          if (!readOnly && code) onSelect(String(code));
        }}
        choices={choices.map((choice) => ({ value: choice.value, text: choice.label }))}
      />
    );
  }
  return (
    <DropdownSelect
      title={title}
      options={choices}
      value={value}
      onSelect={(code) => {
        if (!readOnly) onSelect(code);
      }}
      disabled={readOnly}
    />
  );
}

function optionLabel(
  definition: QuestionnaireDefinitionSnapshot,
  questionKey: string,
  code: string,
  locale: 'fr' | 'en'
): string {
  for (const section of walk(definition.sections)) {
    const question = section.questions.find((item) => item.stableKey === questionKey);
    const option = question?.options.find((item) => item.stableKey === code);
    if (option) return resolveLocalized(option.label, locale);
  }
  return '';
}

function cropLabel(
  definition: QuestionnaireDefinitionSnapshot,
  code: string,
  locale: 'fr' | 'en'
): string {
  return optionLabel(definition, 'crop', code, locale) || code;
}

function walk(sections: SectionDefinition[]): SectionDefinition[] {
  return sections.flatMap((section) => [section, ...walk(section.sections ?? [])]);
}

function isEmpty(value: SurveyAnswerValue): boolean {
  if (value == null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

const styles = StyleSheet.create({
  readingCard: {
    alignItems: 'center',
    gap: spacing.s,
    padding: spacing.m,
    marginBottom: spacing.s,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: colors.bordure,
    backgroundColor: colors.blanc,
  },
  readingHint: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
  readingRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.l },
  readingItem: { fontFamily: typography.fontFamily.bold, fontSize: 64, lineHeight: 76, color: colors.texte },
  root: { gap: spacing.m },
  section: { gap: spacing.s, marginBottom: spacing.s },
  sectionTitle: {
    ...typography.presets.titleMedium,
    color: colors.vert,
    fontFamily: typography.fontFamily.bold,
  },
  roster: {
    gap: spacing.xs,
    padding: spacing.s,
    borderRadius: radius.m,
    backgroundColor: colors.surface2,
    marginBottom: spacing.s,
  },
  contextKicker: {
    ...typography.presets.labelSmall,
    color: colors.vert,
    fontFamily: typography.fontFamily.bold,
    letterSpacing: 0.6,
  },
  contextTitle: {
    ...typography.presets.titleMedium,
    color: colors.texte,
    fontFamily: typography.fontFamily.bold,
  },
  contextMeta: {
    ...typography.presets.bodySmall,
    color: colors.texteSecondaire,
    marginBottom: spacing.xs,
  },
  stack: { gap: spacing.xs },
  listRow: { gap: spacing.xxs },
  listIndex: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
    fontFamily: typography.fontFamily.bold,
  },
  listInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.bordure,
    borderRadius: radius.s,
    paddingHorizontal: spacing.s,
    backgroundColor: colors.blanc,
    color: colors.texte,
    ...typography.presets.bodyMedium,
  },
  textButton: { alignSelf: 'flex-start', paddingVertical: spacing.xs },
  textButtonLabel: { ...typography.presets.labelSmall, color: colors.erreur, fontFamily: typography.fontFamily.bold },
  addButton: {
    minHeight: 48,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.vert,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blanc,
  },
  addLabel: { ...typography.presets.bodyMedium, color: colors.vert, fontFamily: typography.fontFamily.bold },
  restore: { paddingVertical: spacing.xs },
  restoreText: { ...typography.presets.bodySmall, color: colors.vert, fontFamily: typography.fontFamily.bold },
  unknown: {
    minHeight: 48,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.blanc,
  },
  unknownOn: { backgroundColor: colors.vert, borderColor: colors.vert },
  unknownText: { ...typography.presets.bodyMedium, color: colors.texte, fontFamily: typography.fontFamily.bold },
  unknownTextOn: { color: colors.blanc },
  photoList: { gap: spacing.sm },
  photoCard: {
    borderWidth: 2,
    borderColor: colors.bordure,
    borderRadius: radius.m,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  photoCardOn: { borderColor: colors.vert },
  photoRow: { flexDirection: 'row', gap: 2 },
  photo: { flex: 1, height: 150, backgroundColor: colors.surface2 },
  photoImage: { width: '100%', height: '100%' },
  zoomBadge: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
    backgroundColor: colors.photoOverlay,
    borderRadius: radius.full,
    padding: spacing.xxs,
  },
  viewer: { flex: 1, backgroundColor: colors.photoBackdrop },
  viewerBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    paddingTop: spacing.xxl + spacing.m,
    paddingHorizontal: spacing.m,
    paddingBottom: spacing.s,
    backgroundColor: colors.photoOverlay,
  },
  viewerTitle: { ...typography.presets.bodyLarge, color: colors.blanc, flex: 1 },
  viewerClose: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, minHeight: 48, paddingHorizontal: spacing.s },
  viewerCloseText: { ...typography.presets.bodyLarge, fontFamily: typography.fontFamily.bold, color: colors.blanc },
  photoLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.s,
  },
  photoLabel: { ...typography.presets.bodyLarge, color: colors.texte, flex: 1 },
  photoLabelOn: { fontFamily: typography.fontFamily.bold, color: colors.vert },
  linkedEmpty: { ...typography.presets.bodySmall, color: colors.texteSecondaire },
});
