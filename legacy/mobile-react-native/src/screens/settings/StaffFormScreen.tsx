import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { Text } from '../../components/Text';
import { Button, Card, Field, Header, Screen, Segmented } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { deleteUser, getUser, listUsers, saveUser } from '../../db/repo';
import { isValidPin, isWeakPin } from '../../db/pin';
import type { Role } from '../../db/types';
import { useSession } from '../../state/session';
import { useI18n } from '../../i18n';
import type { RootScreen } from '../../navigation/types';
import { colors, spacing, type } from '../../theme';

export default function StaffFormScreen({ navigation, route }: RootScreen<'StaffForm'>) {
  const userId = route.params?.userId;
  const { user: me } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('attendant');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = !!userId;
  const isMe = userId === me?.id;

  useEffect(() => {
    if (!userId) return;
    void getUser(userId).then((u) => {
      if (!u) return;
      setName(u.name);
      setRole(u.role);
    });
  }, [userId]);

  const save = async () => {
    if (name.trim().length < 2) return setError(t('staff.errName'));
    if (!editing || pin) {
      if (!isValidPin(pin)) return setError(t('pin.mustBe4'));
      if (isWeakPin(pin)) return setError(t('pin.weak'));
    }
    if (isMe && role !== 'admin') return setError(t('staff.errOwnAdmin'));
    setSaving(true);
    await saveUser({ id: userId, name, role, pin: pin || undefined });
    toast(editing ? t('staff.updated') : t('staff.added'));
    navigation.goBack();
    return undefined;
  };

  const remove = async () => {
    const admins = (await listUsers()).filter((u) => u.role === 'admin');
    if (role === 'admin' && admins.length <= 1) {
      Alert.alert(t('staff.cannotRemove'), t('staff.needAdmin'));
      return;
    }
    Alert.alert(t('staff.removeTitle'), t('staff.removeText', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.remove'),
        style: 'destructive',
        onPress: async () => {
          await deleteUser(userId!);
          toast(t('staff.removed'));
          navigation.goBack();
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen scroll>
        <Header title={editing ? t('staff.editTitle') : t('staff.newTitle')} onBack={() => navigation.goBack()} />
        <Field label={t('staff.name')} icon="person-outline" placeholder={t('staff.namePlaceholder')} value={name} onChangeText={setName} autoCapitalize="words" />
        <Text style={[type.label, { marginBottom: spacing.sm }]}>{t('staff.role')}</Text>
        <Segmented<Role>
          value={role}
          onChange={setRole}
          options={[
            { value: 'attendant', label: t('roles.salesAttendant'), icon: 'person-outline' },
            { value: 'admin', label: t('roles.admin'), icon: 'shield-checkmark-outline' },
          ]}
        />
        <Card style={{ marginTop: spacing.md, marginBottom: spacing.xl, backgroundColor: colors.infoSoft }}>
          <Text style={[type.body, { color: colors.inkSoft, lineHeight: 21 }]}>
            {role === 'admin' ? t('staff.adminInfo') : t('staff.attendantInfo')}
          </Text>
        </Card>
        <Field
          label={editing ? t('staff.newPinKeep') : t('staff.pin')}
          icon="keypad-outline"
          keyboardType="number-pad"
          secureTextEntry
          maxLength={4}
          placeholder="••••"
          value={pin}
          onChangeText={(t) => setPin(t.replace(/\D/g, ''))}
        />
        {error ? <Text style={{ color: colors.danger, fontWeight: '600', marginBottom: spacing.md }}>{error}</Text> : null}
        <Button label={editing ? t('common.save') : t('settings.addAttendant')} icon="checkmark" onPress={save} loading={saving} />
        {editing && !isMe ? <Button label={t('staff.remove')} icon="trash-outline" variant="ghost" onPress={remove} style={{ marginTop: spacing.sm }} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
