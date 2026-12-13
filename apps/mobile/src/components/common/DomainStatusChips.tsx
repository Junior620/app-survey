import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { StatusChip } from './StatusChip';
import { mappingStatusChip, mappingStatusLabel } from '../../mapping/labels';
import { statusLabel } from '../../utils/format';

type Props = { status: string | null | undefined; style?: StyleProp<ViewStyle> };

/** Training: « En cours » until saved, « Soumise » once saved, « Annulée ». */
export function TrainingStatusChip({ status, style }: Props) {
  const label = statusLabel('formation', status ?? 'in_progress');
  const tone = status === 'cancelled' ? 'brouillon' : label === 'Soumise' ? 'valide' : 'encours';
  return <StatusChip status={tone} label={label} style={style} />;
}

/** Training session: « Enregistrée » once closed, else « En cours ». */
export function SessionStatusChip({ status, style }: Props) {
  const tone = status === 'closed' ? 'valide' : status === 'cancelled' ? 'brouillon' : 'encours';
  return <StatusChip status={tone} label={statusLabel('seance', status ?? 'planned')} style={style} />;
}

/** Plot mapping: « Non cartographiée » (to do) or the captured state. */
export function MappingStatusChip({ status, style }: Props) {
  return <StatusChip status={mappingStatusChip(status)} label={mappingStatusLabel(status)} style={style} />;
}
