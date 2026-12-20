import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, Pressable, Platform, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  PrimaryButton,
  SecondaryButton,
  FormTextField,
  KeyboardAwareScrollView,
  DropdownSelect,
  IconNote,
} from '../../src/components/common';
import { DemoModeBanner } from '../../src/components/agent';
import { SignaturePad, type SignaturePadHandle } from '../../src/components/consent/SignaturePad';
import { ConsentReadButton } from '../../src/components/consent/ConsentReadButton';
import { consentBody } from '../../src/survey/consentDefinitions';
import { colors, radius, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import { accessReasonNow, myAssignmentNow, readOnlyMessage, useAccessChecker } from '../../src/data/siteAccess';
import {
  createParcelle,
  createPlanteur,
  findPlanteurDuplicates,
  getPlanteurById,
  getSiteById,
  hasPlanterPhoto,
  hasPlanterSignature,
  listSecteursForSite,
  createSecteur,
  listSiteCooperatives,
  savePlanterPhoto,
  savePlanterSignature,
  suggestPlanteurCode,
  updatePlanteur,
  parcelleCode as makeParcelleCode,
  parcelleName as makeParcelleName,
  type SecteurListItem,
  type SiteCooperativeListItem,
  planterSexLabel,
  type PlanterSex,
} from '../../src/data';
import { haptics } from '../../src/utils/haptics';
import { PLANTER_EDUCATION_LEVELS } from '../../src/survey/household/planterRespondent';
import { promptUnsavedExit, useSmartBack } from '../../src/navigation';
import { nextSecteurCode } from '../../src/data/repositories/codesRepository';
import { plural } from '../../src/utils/format';

/** Age in whole years, or null when empty or out of range. */
function parseAge(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 10 && n <= 110 ? n : null;
}

/** Year of birth giving an age between 10 and 110, or null. */
function parseBirthYear(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{4}$/.test(t)) return null;
  const year = Number(t);
  const age = new Date().getFullYear() - year;
  return age >= 10 && age <= 110 ? year : null;
}

/** Highest plot count the form accepts (P1…P20). */
const MAX_PARCELLES = 20;

export default function PlanteurFormScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ siteId?: string; planteurId?: string; mode?: string }>();
  const isEdit = params.mode === 'edit' || !!params.planteurId;
  /** An assigned agent records only in his sector and cooperatives (migration 025). */
  const checkAccess = useAccessChecker();
  /** Cooperative of the planter when the form opened (kept in the choices when editing). */
  const originalCoopRef = useRef<string | null>(null);

  const { user, profile } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const currentCooperativeId = useSiteContext((s) => s.currentCooperativeId);
  const accountId = user?.id || profile?.id || 'local-account';
  /** The planter code is made automatically; only the admin sees and changes it. */
  const isAdmin = (profile?.role || user?.role) === 'ADMIN';
  const siteCodeRef = useRef('');
  const siteIdParam = params.siteId || currentSiteId;

  const [secteurs, setSecteurs] = useState<SecteurListItem[]>([]);
  const [secteurIdState, setSecteurId] = useState<string | null>(null);
  const [cooperatives, setCooperatives] = useState<SiteCooperativeListItem[]>([]);
  const [siteCoopId, setSiteCoopId] = useState<string | null>(null);
  const [siteId, setSiteId] = useState<string | null>(siteIdParam || null);
  const [siteLabel, setSiteLabel] = useState('');
  const [code, setCode] = useState('');
  const [nom, setNom] = useState('');
  const [prenoms, setPrenoms] = useState('');
  const [telephone, setTelephone] = useState('');
  const [cni, setCni] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [sexe, setSexe] = useState<PlanterSex | null>(null);
  const [village, setVillage] = useState('');
  /** Asked here once; the household surveys reuse them for the planter. */
  const [age, setAge] = useState('');
  const [niveau, setNiveau] = useState<string | null>(null);
  const [idAvail, setIdAvail] = useState<'not_collected' | 'not_available' | 'provided'>(
    'not_collected'
  );
  /** Plots of a new planter, named P1, P2… by position: only the declared area is typed. */
  const [parcelles, setParcelles] = useState<string[]>([]);
  const codeSuggested = useRef(false);
  const [dupes, setDupes] = useState<
    { code: string; nom: string; prenoms: string; match: string }[]
  >([]);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const defaultSecteurApplied = useRef(false);
  /** The planter signs once here; the signature serves every survey consent. */
  const padRef = useRef<SignaturePadHandle>(null);
  const [inked, setInked] = useState(false);
  const [alreadySigned, setAlreadySigned] = useState(false);
  const [resign, setResign] = useState(false);
  const [drawing, setDrawing] = useState(false);
  /** The consent is read to the planter before the planter signs. */
  const [consentRead, setConsentRead] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [alreadyPhoto, setAlreadyPhoto] = useState(false);
  const baselineRef = useRef<string | null>(null);
  const skipDirtyRef = useRef(false);
  const saveAndQuitRef = useRef<(() => Promise<void>) | null>(null);

  const formSnapshot = () =>
    JSON.stringify({
      code,
      nom,
      prenoms,
      telephone,
      cni,
      birthYear,
      sexe,
      village,
      age,
      niveau,
      secteurId: secteurIdState,
      siteCoopId,
      idAvail,
      parcelles,
      inked,
      photoUri,
    });

  const leaveClean = () => {
    skipDirtyRef.current = true;
    router.back();
  };

  const { goBack } = useSmartBack({
    onDirtyExit: () =>
      promptUnsavedExit({
        isDirty:
          !skipDirtyRef.current &&
          baselineRef.current != null &&
          baselineRef.current !== formSnapshot(),
        onDiscard: leaveClean,
        onSaveQuit: () => {
          void saveAndQuitRef.current?.();
        },
      }),
  });

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        if (isEdit && params.planteurId) {
          setLoading(true);
          try {
            const p = await getPlanteurById(accountId, params.planteurId);
            if (!alive || !p) return;
            setCode(p.code);
            setNom(p.nom);
            setPrenoms(p.prenoms);
            setTelephone(p.telephone || '');
            setCni(p.idDocumentNumber || '');
            setBirthYear(p.anneeNaissance != null ? String(p.anneeNaissance) : '');
            setSexe(p.sexe);
            setVillage(p.villageNom || '');
            setAge(p.age != null ? String(p.age) : '');
            setNiveau(p.niveauScolarite);
            setAlreadySigned(await hasPlanterSignature(p.id).catch(() => false));
            setAlreadyPhoto(await hasPlanterPhoto(p.id).catch(() => false));
            setSecteurId(p.secteurId);
            setSiteId(p.siteId);
            setIdAvail((p.idDocumentAvailability as typeof idAvail) || 'not_collected');
            const [s, site, coops] = await Promise.all([
              listSecteursForSite(accountId, p.siteId),
              getSiteById(accountId, p.siteId),
              listSiteCooperatives(p.siteId),
            ]);
            if (!alive) return;
            setSecteurs(s.filter((x) => x.status === 'active'));
            setSiteLabel(site ? `${site.name} (${site.code})` : p.siteId);
            setCooperatives(coops);
            // A cooperative removed since then counts as none: the agent picks a new one.
            const ownCoop = coops.some((c) => c.id === p.siteCooperativeId) ? p.siteCooperativeId : null;
            originalCoopRef.current = ownCoop;
            setSiteCoopId(ownCoop);
            baselineRef.current = JSON.stringify({
              code: p.code,
              nom: p.nom,
              prenoms: p.prenoms,
              telephone: p.telephone || '',
              cni: p.idDocumentNumber || '',
              birthYear: p.anneeNaissance != null ? String(p.anneeNaissance) : '',
              sexe: p.sexe,
              village: p.villageNom || '',
              age: p.age != null ? String(p.age) : '',
              niveau: p.niveauScolarite,
              secteurId: p.secteurId,
              siteCoopId: ownCoop,
              idAvail: (p.idDocumentAvailability as typeof idAvail) || 'not_collected',
              parcelles: [],
              inked: false,
              photoUri: null,
            });
          } finally {
            if (alive) setLoading(false);
          }
        } else if (siteIdParam) {
          setSiteId(siteIdParam);
          const [s, site, coops] = await Promise.all([
            listSecteursForSite(accountId, siteIdParam),
            getSiteById(accountId, siteIdParam),
            listSiteCooperatives(siteIdParam),
          ]);
          if (!alive) return;
          siteCodeRef.current = site?.code ?? '';
          // The code is made once (site code + next number); only the admin can change it.
          let suggestedCode = code;
          if (!codeSuggested.current) {
            suggestedCode = await suggestPlanteurCode(site?.code ?? '').catch(() => '');
            if (!alive) return;
            codeSuggested.current = true;
            setCode(suggestedCode);
          }
          setCooperatives(coops);
          const active = s.filter((x) => x.status === 'active');
          setSecteurs(active);
          // New planter: in the agent's sector when he has one, else the first sector.
          const mine = myAssignmentNow();
          const mySector = mine && mine.siteId === siteIdParam ? active.find((x) => x.id === mine.secteurId)?.id ?? null : null;
          const defaultSecteur = mySector ?? active[0]?.id ?? null;
          if (defaultSecteur && !defaultSecteurApplied.current) {
            setSecteurId(defaultSecteur);
            defaultSecteurApplied.current = true;
          }
          // ...and in the cooperative opened from the site screen, if he works on it.
          const actable = coops.filter(
            (c) => accessReasonNow({ siteId: siteIdParam, secteurId: defaultSecteur, siteCooperativeId: c.id }) === 'ok'
          );
          const openedCoop =
            actable.find((c) => c.id === currentCooperativeId)?.id ?? (actable.length === 1 ? actable[0].id : null);
          setSiteCoopId(openedCoop);
          setSiteLabel(site ? `${site.name} (${site.code})` : siteIdParam);
          setLoading(false);
          setTimeout(() => {
            baselineRef.current = JSON.stringify({
              code: suggestedCode,
              nom: '',
              prenoms: '',
              telephone: '',
              cni: '',
              birthYear: '',
              sexe: null,
              village: '',
              age: '',
              niveau: null,
              secteurId: defaultSecteur,
              siteCoopId: openedCoop,
              idAvail: 'not_collected',
              parcelles: [],
              inked: false,
              photoUri: null,
            });
          }, 0);
        } else {
          setLoading(false);
          setTimeout(() => {
            baselineRef.current = formSnapshot();
          }, 0);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, isEdit, params.planteurId, siteIdParam, currentCooperativeId])
  );

  const checkDupes = async (planterCode: string) => {
    const d = await findPlanteurDuplicates(
      accountId,
      { code: planterCode, nom, prenoms, telephone: telephone || null },
      isEdit ? params.planteurId : undefined
    );
    setDupes(d);
    return d;
  };

  /** Cooperatives the agent may record in (all of them for the admin or an unassigned agent). */
  const coopChoices = useMemo(
    () =>
      cooperatives.filter(
        (c) =>
          c.id === originalCoopRef.current ||
          checkAccess({ siteId, secteurId: secteurIdState, siteCooperativeId: c.id }) === 'ok'
      ),
    [cooperatives, checkAccess, siteId, secteurIdState]
  );

  const onSave = async () => {
    if (!siteId) {
      Alert.alert('Site requis', 'Ouvrez d’abord un site.');
      return;
    }
    if (!nom.trim()) {
      Alert.alert('Champ requis', 'Le nom est obligatoire.');
      return;
    }
    let finalCode = code.trim();
    if (!finalCode && !isEdit) {
      // The agent does not see the code: make it now if it could not be made at opening.
      finalCode = await suggestPlanteurCode(siteCodeRef.current).catch(() => '');
      setCode(finalCode);
    }
    if (!finalCode) {
      Alert.alert('Code planteur', 'Le code du planteur n’a pas pu être créé. Réessayez.');
      return;
    }
    const yearValue = parseBirthYear(birthYear);
    if (birthYear.trim() && yearValue == null) {
      Alert.alert('Année invalide', 'Saisissez l’année de naissance sur 4 chiffres, par exemple 1978.');
      return;
    }
    if (!isEdit && (yearValue == null || !village.trim())) {
      Alert.alert('Champs requis', 'Indiquez l’année de naissance et le village du planteur.');
      return;
    }
    const ageValue = parseAge(age);
    if (age.trim() && ageValue == null) {
      Alert.alert('Âge invalide', 'Saisissez l’âge en années, entre 10 et 110 ans.');
      return;
    }
    // New planters: age and schooling are required (the household survey no longer asks them).
    if (!isEdit && (ageValue == null || !niveau)) {
      Alert.alert('Champs requis', 'Indiquez l’âge et le niveau de scolarité du planteur.');
      return;
    }
    if (cooperatives.length > 0 && !siteCoopId) {
      Alert.alert('Coopérative requise', 'Choisissez la coopérative du planteur.');
      return;
    }
    const access = checkAccess({ siteId, secteurId: secteurIdState, siteCooperativeId: siteCoopId });
    if (access !== 'ok') {
      Alert.alert('Consultation seule', readOnlyMessage(access));
      return;
    }
    const d = await checkDupes(finalCode);
    if (d.length > 0) {
      Alert.alert(
        'Doublons possibles',
        `${plural(d.length, 'fiche similaire trouvée', 'fiches similaires trouvées')}. Aucune fusion automatique. Continuer quand même ?`,
        [
          { text: 'Annuler', style: 'cancel' },
          { text: 'Enregistrer quand même', onPress: () => doSave(finalCode) },
        ]
      );
      return;
    }
    await doSave(finalCode);
  };

  const saveSignatureFor = async (planteurId: string) => {
    if (padRef.current && !padRef.current.isEmpty()) {
      await savePlanterSignature(accountId, planteurId, padRef.current.toSvg());
    }
    if (photoUri) await savePlanterPhoto(accountId, planteurId, photoUri);
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission refusée', 'Autorisez la caméra pour photographier le planteur.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.5 });
    if (result.canceled || !result.assets?.[0]) return;
    setPhotoUri(result.assets[0].uri);
  };

  const doSave = async (planterCode: string) => {
    if (!siteId) return;
    // The agent no longer picks a sector: the site's first one, created if the site has none.
    const secteurId =
      secteurIdState ?? (await createSecteur(accountId, siteId, { code: await nextSecteurCode(siteId), name: 'Secteur principal' })).id;
    setSecteurId(secteurId);
    const extra = {
      idDocumentNumber: cni.trim() || null,
      anneeNaissance: parseBirthYear(birthYear),
      villageNom: village.trim() || null,
      sexe,
    };
    setSaving(true);
    try {
      if (isEdit && params.planteurId) {
        await updatePlanteur(accountId, params.planteurId, {
          ...extra,
          code: planterCode,
          nom,
          prenoms,
          telephone: telephone || null,
          secteurId,
          siteCooperativeId: siteCoopId,
          idDocumentAvailability: idAvail,
          age: parseAge(age),
          niveauScolarite: niveau,
        });
        await saveSignatureFor(params.planteurId);
        haptics.notificationSuccess();
        skipDirtyRef.current = true;
        Alert.alert(
          'Enregistré',
          'Sauvegardé en local. Envoi automatique dès que le réseau est disponible.',
          [
          { text: 'OK', onPress: leaveClean },
        ]);
      } else {
        const p = await createPlanteur(accountId, {
          ...extra,
          code: planterCode,
          nom,
          prenoms,
          telephone: telephone || null,
          siteId,
          secteurId,
          siteCooperativeId: siteCoopId,
          idDocumentAvailability: idAvail,
          age: parseAge(age),
          niveauScolarite: niveau,
        });
        await saveSignatureFor(p.id);
        for (let i = 0; i < parcelles.length; i++) {
          const ha = parcelles[i].trim().replace(',', '.');
          const value = ha ? Number(ha) : NaN;
          await createParcelle(accountId, {
            planteurId: p.id,
            siteId,
            code: makeParcelleCode(planterCode, i),
            name: makeParcelleName(i),
            superficieDeclareeHa: Number.isFinite(value) ? value : null,
          });
        }
        haptics.notificationSuccess();
        skipDirtyRef.current = true;
        // Consent, signature and photo are taken once here, at registration, for every questionnaire.
        router.replace({
          pathname: '/(protected)/survey-consent',
          params: { planteurId: p.id, siteId },
        } as never);
      }
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  saveAndQuitRef.current = onSave;

  return (
    <AppScreen padding={0} backgroundColor={colors.fond} keyboardAvoiding>
      <AppHeader
        title={isEdit ? 'Modifier le planteur' : 'Nouveau planteur'}
        subtitle={isEdit ? 'Modification' : 'Nouveau planteur'}
        onBack={goBack}
      />
      <KeyboardAwareScrollView
        style={styles.flex}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!drawing}
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      >
        {demoEnabled ? <DemoModeBanner /> : null}
        {loading ? (
          <Text style={styles.ctx}>Chargement…</Text>
        ) : (
          <>
            <Text style={styles.ctx}>Site : {siteLabel || siteId || 'non sélectionné'}</Text>

            {cooperatives.length > 0 && coopChoices.length === 0 ? (
              <Text style={styles.ctx}>Aucune coopérative de ce site ne vous est affectée : demandez à l’administrateur.</Text>
            ) : null}
            {coopChoices.length > 0 ? (
              <>
                <Text style={styles.label}>Coopérative *</Text>
                {coopChoices.map((c) => (
                  <Pressable
                    key={c.id}
                    onPress={() => setSiteCoopId(c.id)}
                    style={[styles.secteur, siteCoopId === c.id && styles.secteurOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: siteCoopId === c.id }}
                  >
                    <Text style={styles.secteurText}>{c.code ? `${c.code} — ${c.name}` : c.name}</Text>
                  </Pressable>
                ))}
              </>
            ) : null}

            {isAdmin ? (
              <FormTextField
                label="Code planteur"
                value={code}
                onChangeText={setCode}
                required
                autoCapitalize="characters"
                returnKeyType="next"
              />
            ) : null}
            <FormTextField
              label="Nom"
              value={nom}
              onChangeText={setNom}
              required
              returnKeyType="next"
              autoComplete="family-name"
            />
            <FormTextField
              label="Prénoms (facultatif)"
              value={prenoms}
              onChangeText={setPrenoms}
              returnKeyType="next"
              autoComplete="given-name"
            />
            <Text style={styles.label}>Sexe</Text>
            <View style={styles.sexRow}>
              {(['M', 'F'] as const).map((code) => (
                <Pressable
                  key={code}
                  onPress={() => setSexe(code)}
                  style={[styles.secteur, styles.sexChoice, sexe === code && styles.secteurOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: sexe === code }}
                >
                  <Text style={styles.secteurText}>{planterSexLabel(code)}</Text>
                </Pressable>
              ))}
            </View>
            <FormTextField
              label="Année de naissance"
              value={birthYear}
              onChangeText={(t) => {
                const digits = t.replace(/[^0-9]/g, '');
                setBirthYear(digits);
                // The age follows the year of birth; it can still be corrected.
                const year = parseBirthYear(digits);
                if (year != null) setAge(String(new Date().getFullYear() - year));
              }}
              keyboardType="number-pad"
              required={!isEdit}
              maxLength={4}
              placeholder="ex. 1978"
            />
            <FormTextField
              label="Âge (ans)"
              value={age}
              onChangeText={(t) => setAge(t.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              required={!isEdit}
              maxLength={3}
            />
            <FormTextField
              label="Village"
              value={village}
              onChangeText={setVillage}
              required={!isEdit}
              returnKeyType="next"
              autoCapitalize="words"
            />
            <FormTextField
              label="Téléphone (facultatif)"
              value={telephone}
              onChangeText={setTelephone}
              keyboardType="phone-pad"
              returnKeyType="next"
            />
            <FormTextField
              label="Numéro de CNI (facultatif)"
              value={cni}
              onChangeText={setCni}
              autoCapitalize="characters"
              returnKeyType="done"
            />

            <Text style={styles.label}>Niveau de scolarité{isEdit ? '' : ' *'}</Text>
            <View style={styles.levels}>
              <DropdownSelect
                title="Niveau de scolarité"
                placeholder="Choisir le niveau"
                value={niveau}
                onSelect={setNiveau}
                options={PLANTER_EDUCATION_LEVELS.map((l) => ({ value: l.code, label: l.label }))}
              />
            </View>

            <Text style={styles.section}>Photo du planteur</Text>
            {photoUri ? (
              <>
                <Image source={{ uri: photoUri }} style={styles.photo} accessibilityLabel="Photo du planteur" />
                <SecondaryButton title="Reprendre la photo" onPress={() => void takePhoto()} />
              </>
            ) : (
              <>
                {alreadyPhoto ? (
                  <IconNote
                    icon="check"
                    tone="success"
                    text="Photo enregistrée. Elle vaut pour le consentement de toutes les enquêtes."
                  />
                ) : (
                  <Text style={styles.hint}>Facultatif ici : sans photo, elle sera prise au consentement.</Text>
                )}
                <SecondaryButton
                  title={alreadyPhoto ? 'Prendre une nouvelle photo' : 'Prendre la photo'}
                  onPress={() => void takePhoto()}
                />
              </>
            )}

            {!isEdit ? (
              <>
                <Text style={styles.section}>Parcelles</Text>
                <FormTextField
                  label="Combien de parcelles avez-vous ?"
                  value={parcelles.length > 0 ? String(parcelles.length) : ''}
                  onChangeText={(t) => {
                    const n = Math.min(MAX_PARCELLES, Math.max(0, parseInt(t.replace(/[^0-9]/g, ''), 10) || 0));
                    // Keep the areas already typed; add or drop rows at the end.
                    setParcelles((list) => Array.from({ length: n }, (_, j) => list[j] ?? ''));
                  }}
                  keyboardType="number-pad"
                />
                {parcelles.map((ha, i) => (
                  <View key={i} style={styles.parcelleRow}>
                    <View style={styles.parcelleBadge}>
                      <Text style={styles.parcelleBadgeText}>{makeParcelleName(i)}</Text>
                    </View>
                    <View style={styles.flex}>
                      <FormTextField
                        label="Superficie (ha)"
                        value={ha}
                        onChangeText={(t) => setParcelles((list) => list.map((x, j) => (j === i ? t : x)))}
                        keyboardType="decimal-pad"
                      />
                    </View>
                  </View>
                ))}
              </>
            ) : null}

            <Text style={styles.section}>Signature du planteur</Text>
            {alreadySigned && !resign ? (
              <>
                <IconNote
                  icon="check"
                  tone="success"
                  text="Signature enregistrée. Elle vaut pour le consentement de toutes les enquêtes."
                />
                <SecondaryButton title="Signer à nouveau" onPress={() => setResign(true)} />
              </>
            ) : (
              <>
                <Text style={styles.hint}>
                  D’abord, lisez le consentement au planteur. Ensuite, il signe dans le cadre. Cette signature
                  servira pour le consentement de toutes ses enquêtes. Facultatif ici : sans signature, elle sera
                  demandée au consentement.
                </Text>
                <ConsentReadButton
                  body={consentBody('fr', profile?.fullName?.trim() || user?.email || '')}
                  read={consentRead}
                  onRead={() => setConsentRead(true)}
                />
                {consentRead ? (
                  <>
                    <View onTouchStart={() => setDrawing(true)} onTouchEnd={() => setDrawing(false)} onTouchCancel={() => setDrawing(false)}>
                      <SignaturePad ref={padRef} onChange={(empty) => setInked(!empty)} />
                    </View>
                    <SecondaryButton title="Effacer la signature" onPress={() => padRef.current?.clear()} disabled={!inked} />
                  </>
                ) : (
                  <Text style={styles.hint}>Le cadre de signature apparaît après la lecture du consentement.</Text>
                )}
              </>
            )}

            {dupes.length > 0 ? (
              <Text style={styles.dupe}>
                Indices de doublon : {dupes.map((d) => `${d.code} (${d.match})`).join(', ')}
              </Text>
            ) : null}

            <PrimaryButton
              title={isEdit ? 'Enregistrer' : 'Créer le planteur'}
              onPress={onSave}
              loading={saving}
            />
          </>
        )}
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  photo: { width: 160, height: 160, borderRadius: radius.m, backgroundColor: colors.bordure, alignSelf: 'center' },
  container: { padding: spacing.m, paddingBottom: spacing.xxl + 120 },
  ctx: {
    ...typography.presets.labelSmall,
    color: colors.vert,
    marginBottom: spacing.s,
    fontFamily: typography.fontFamily.bold,
  },
  label: {
    ...typography.presets.labelLarge,
    fontFamily: typography.fontFamily.semibold,
    marginBottom: spacing.xs,
    color: colors.texte,
  },
  hint: {
    ...typography.presets.bodySmall,
    color: colors.attention,
    marginBottom: spacing.s,
  },
  secteur: {
    padding: spacing.s,
    borderRadius: radius.s,
    borderWidth: 1,
    borderColor: colors.bordure,
    marginBottom: spacing.xs,
    backgroundColor: colors.blanc,
    minHeight: 48,
    justifyContent: 'center',
  },
  sexRow: { flexDirection: 'row', gap: spacing.s },
  sexChoice: { flex: 1, alignItems: 'center' },
  secteurOn: {
    borderColor: colors.vert,
    backgroundColor: colors.vertClair,
  },
  secteurText: {
    ...typography.presets.labelMedium,
    color: colors.texte,
  },
  section: {
    ...typography.presets.titleSmall,
    fontFamily: typography.fontFamily.bold,
    marginTop: spacing.m,
    marginBottom: spacing.s,
    color: colors.texte,
  },
  levels: { marginBottom: spacing.s },
  parcelleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.s },
  parcelleBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.s,
    backgroundColor: colors.vertClair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  parcelleBadgeText: { ...typography.presets.labelLarge, fontFamily: typography.fontFamily.bold, color: colors.vert },

  dupe: {
    ...typography.presets.bodySmall,
    color: colors.attention,
    marginBottom: spacing.s,
  },
});
