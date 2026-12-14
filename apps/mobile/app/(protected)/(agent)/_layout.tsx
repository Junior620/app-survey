import React, { useMemo } from 'react';
import { Tabs, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { colors, spacing, typography, layout } from '../../../src/theme';
import { SemanticIcon } from '../../../src/components/common';
import { useSyncStatusStore } from '../../../src/stores/useSyncStatusStore';
import { isImmersivePath } from '../../../src/navigation';
import { RoleGate, ROLE_AREAS } from '../../../src/navigation';

function AgentLayoutContent() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const pendingCount = useSyncStatusStore((s) => s.pendingCount);
  const bottomPad = Math.max(insets.bottom, spacing.s);
  /** Icon (28) + label (16) + small gaps need ~56 px; below that they slide onto the gesture bar. */
  const tabBarHeight = spacing.xs + 56 + bottomPad;
  const hideTabs = isImmersivePath(pathname);

  const tabBarStyle = useMemo(
    () =>
      hideTabs
        ? { display: 'none' as const }
        : {
            backgroundColor: colors.blanc,
            borderTopColor: colors.bordure,
            borderTopWidth: 1,
            height: tabBarHeight,
            paddingBottom: bottomPad,
            paddingTop: spacing.xs,
          },
    [hideTabs, tabBarHeight, bottomPad]
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.vert,
        tabBarInactiveTintColor: colors.texteSecondaire,
        tabBarStyle,
        tabBarLabelStyle: {
          ...typography.presets.labelSmall,
          marginTop: 2,
        },
        tabBarItemStyle: {
          justifyContent: 'center',
          paddingVertical: 4,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          tabBarIcon: ({ color }) => (
            <SemanticIcon name="home" size={layout.iconSize} color={String(color)} />
          ),
          tabBarAccessibilityLabel: t('tabs.homeA11y'),
        }}
      />
      <Tabs.Screen
        name="terrain"
        options={{
          title: t('tabs.field'),
          tabBarIcon: ({ color }) => (
            <SemanticIcon name="producer" size={layout.iconSize} color={String(color)} />
          ),
          tabBarAccessibilityLabel: t('tabs.fieldA11y'),
        }}
      />
      <Tabs.Screen
        name="sync"
        options={{
          title: t('tabs.sync'),
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.attentionFonce,
            color: colors.blanc,
            fontSize: 12,
          },
          tabBarIcon: ({ color }) => (
            <SemanticIcon name="sync" size={layout.iconSize} color={String(color)} />
          ),
          tabBarAccessibilityLabel: t('tabs.syncA11y'),
        }}
      />
      <Tabs.Screen
        name="plus"
        options={{
          title: t('tabs.more'),
          tabBarIcon: ({ color }) => (
            <SemanticIcon name="more" size={layout.iconSize} color={String(color)} />
          ),
          tabBarAccessibilityLabel: t('tabs.moreA11y'),
        }}
      />
      {/* Legacy / nested screens — keep reachable, hide from tab bar */}
      <Tabs.Screen name="formations" options={{ href: null }} />
      <Tabs.Screen name="planteurs" options={{ href: null }} />
      <Tabs.Screen name="visites" options={{ href: null }} />
      <Tabs.Screen name="lots" options={{ href: null }} />
    </Tabs>
  );
}

export default function AgentLayout() {
  return (
    <RoleGate allow={ROLE_AREAS.agent}>
      <AgentLayoutContent />
    </RoleGate>
  );
}
