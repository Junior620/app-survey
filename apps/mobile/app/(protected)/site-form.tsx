import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  AppScreen,
  AppHeader,
  FormTextField,
  PrimaryButton,
  SecondaryButton,
  KeyboardAwareScrollView,
  EmptyState,
} from '../../src/components/common';
import { roleHasPermission } from '@appsurvey/shared';
import { DemoModeBanner } from '../../src/components/agent';
import { colors, spacing, typography } from '../../src/theme';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useDemoModeStore } from '../../src/stores/useDemoModeStore';
import { useSiteContext } from '../../src/stores/useSiteContext';
import {
  archiveSite,
  createSite,
  getSiteById,
  getSiteDependencies,
  updateSite,
} from '../../src/data';
import { resolveCooperativeId } from '../../src/data/syncService';
import { nextSiteCode } from '../../src/data/repositories/codesRepository';
import { haptics } from '../../src/utils/haptics';
import { useSmartBack } from '../../src/navigation';
import { plural } from '../../src/utils/format';

export default function SiteFormScreen() {
  const router = useRouter();
  const { goBack } = useSmartBack();
  const { siteId, mode } = useLocalSearchParams<{ siteId?: string; mode?: string }>();
  const isEdit = mode === 'edit' || !!siteId;

  const { user, profile } = useAuthStore();
  const demoEnabled = useDemoModeStore((s) => s.enabled);
  const currentSiteId = useSiteContext((s) => s.currentSiteId);
  const setCurrentSiteId = useSiteContext((s) => s.setCurrentSiteId);
  const accountId = user?.id || profile?.id || 'local-account';
  const cooperativeId = resolveCooperativeId(profile?.cooperativeId);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [locality, setLocality] = useState('');
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ code?: string; name?: string }>({});

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (!isEdit || !siteId) {
        // A new site gets the next number (SITE1, SITE2…): nobody types it.
        void nextSiteCode()
          .then((next) => {
            if (alive) setCode(next);
          })
          .catch(() => undefined)
          .finally(() => {
            if (alive) setLoading(false);
          });
        return () => {
          alive = false;
        };
      }
      (async () => {
        setLoading(true);
        try {
          const site = await getSiteById(accountId, siteId);
          if (!alive || !site) return;
          setCode(site.code);
          setName(site.name);
          setLocality(site.locality);
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [accountId, isEdit, siteId])
  );

  const validate = () => {
    const next: typeof errors = {};
    if (!code.trim()) next.code = 'Indiquez un code.';
    if (!name.trim()) next.name = 'Indiquez un nom.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSave = async () => {
    if (!validate()) {
      haptics.notificationError();
      return;
    }
    setSaving(true);
    try {
      if (isEdit && siteId) {
        await updateSite(accountId, siteId, { code, name, locality, cooperativeId });
        haptics.notificationSuccess();
        Alert.alert(
          'Enregistré',
          'Sauvegardé en local. Envoi automatique dès que le réseau est disponible.',
          [{ text: 'OK', onPress: () => void goBack() }]
        );
      } else {
        const site = await createSite(accountId, { code: await nextSiteCode(), name, locality, cooperativeId });
        await setCurrentSiteId(site.id);
        haptics.notificationSuccess();
        Alert.alert('Site créé', 'Sauvegardé en local. Envoi automatique dès que le réseau est disponible.', [
          {
            text: 'Ouvrir',
            onPress: () =>
              // A new site has no cooperative yet: the admin adds them first.
              router.replace({
                pathname: '/(protected)/site-cooperatives',
                params: { siteId: site.id },
              } as never),
          },
        ]);
      }
    } catch (e: unknown) {
      Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
    } finally {
      setSaving(false);
    }
  };

  const onArchive = async () => {
    if (!siteId) return;
    const deps = await getSiteDependencies(accountId, siteId);
    const detail =
      deps.planteurs + deps.secteurs + deps.formations > 0
        ? `\n\nDonnées liées conservées : ${plural(deps.planteurs, 'planteur')}, ${plural(deps.secteurs, 'secteur')}, ${plural(deps.formations, 'formation')}. Aucune suppression définitive.`
        : '\n\nAucune donnée liée. Le site sera archivé (pas effacé).';

    Alert.alert('Archiver le site', `Confirmer l’archivage ?${detail}`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Archiver',
        style: 'destructive',
        onPress: async () => {
          try {
            await archiveSite(accountId, siteId);
            if (currentSiteId === siteId) await setCurrentSiteId(null);
            haptics.notificationSuccess();
            router.replace('/(protected)/(agent)' as never);
          } catch (e: unknown) {
            Alert.alert('Erreur', e instanceof Error ? e.message : 'Échec');
          }
        },
      },
    ]);
  };

  // Field agents work only on the sites the administrator gave them (server rule, migration 016).
  const role = profile?.role;
  if (!isEdit && !demoEnabled && role && !roleHasPermission(role, 'site.write')) {
    return (
      <AppScreen padding={0} backgroundColor={colors.fond}>
        <AppHeader title="Nouveau site" onBack={() => void goBack()} />
        <EmptyState
          title="Création réservée"
          description="Seul l’administrateur ou le responsable de site peut créer un site. Demandez-lui de vous affecter au bon site."
          actionTitle="Retour"
          onAction={() => void goBack()}
        />
      </AppScreen>
    );
  }

  return (
    <AppScreen padding={0} backgroundColor={colors.fond} keyboardAvoiding>
      <AppHeader
        title={isEdit ? 'Modifier le site' : 'Nouveau site'}
        subtitle={isEdit ? 'Les champs marqués * sont obligatoires' : 'Création d’une station'}
        onBack={() => void goBack()}
      />
      <KeyboardAwareScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {demoEnabled ? <DemoModeBanner /> : null}

        {loading ? (
          <ActivityIndicator color={colors.vert} />
        ) : (
          <>
            <Text style={styles.legend}>* Champs obligatoires</Text>
            <FormTextField
              label="Code"
              value={code}
              onChangeText={(t) => {
                setCode(t);
                if (errors.code) setErrors((e) => ({ ...e, code: undefined }));
              }}
              required={isEdit}
              error={errors.code}
              placeholder={isEdit ? 'ex. SITE1' : undefined}
              autoCapitalize="characters"
              editable={isEdit}
              helperText={isEdit ? undefined : 'Donné automatiquement : le numéro suivant.'}
            />
            <FormTextField
              label="Nom"
              value={name}
              onChangeText={(t) => {
                setName(t);
                if (errors.name) setErrors((e) => ({ ...e, name: undefined }));
              }}
              required
              error={errors.name}
              placeholder="ex. Station Soubré"
            />
            <FormTextField
              label="Localité (facultatif)"
              value={locality}
              onChangeText={setLocality}
              placeholder="ex. Soubré"
            />

            <PrimaryButton
              title={isEdit ? 'Enregistrer' : 'Créer le site'}
              onPress={onSave}
              loading={saving}
              style={{ marginTop: spacing.m }}
            />

            {isEdit ? (
              <View style={styles.archiveBlock}>
                <SecondaryButton title="Archiver le site" onPress={onArchive} />
                <Text style={styles.archiveHint}>
                  L’archivage retire le site de la liste active. Les données liées ne sont pas
                  effacées.
                </Text>
              </View>
            ) : null}

            <Pressable onPress={() => void goBack()} style={styles.cancel}>
              <Text style={styles.cancelText}>Annuler</Text>
            </Pressable>
          </>
        )}
      </KeyboardAwareScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.m, paddingBottom: spacing.xxl },
  legend: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
    marginBottom: spacing.s,
  },
  archiveBlock: { marginTop: spacing.l, gap: spacing.s },
  archiveHint: {
    ...typography.presets.labelSmall,
    color: colors.texteSecondaire,
  },
  cancel: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.m,
  },
  cancelText: {
    ...typography.presets.labelLarge,
    color: colors.vert,
    fontFamily: typography.fontFamily.semibold,
  },
});
