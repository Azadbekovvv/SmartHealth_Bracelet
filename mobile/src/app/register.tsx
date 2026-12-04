import { useInterfaceLanguage } from '../interface-language';
import { AuthBrand, PasswordField } from '../components/auth-fields';
import { MotionPressable, Reveal } from '../components/smarthealth-motion';
import { ScreenBackdrop } from '../components/screen-backdrop';
import { palette, primaryGradient } from '../smarthealth-theme';
import { Link } from 'expo-router';
import { useRef, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { API_URL } from '../session';


export default function RegisterScreen() {
    const ui = useInterfaceLanguage();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState(false);
    const [confirmationRequested, setConfirmationRequested] = useState(false);
    const [code, setCode] = useState('');
    const submitting = useRef(false);

    async function handleRegister() {
        if (submitting.current) return;

        setError('');

        if (!name.trim() || !email.trim()) {
            setError('Введи имя и email.');
            return;
        }

        if (password.length < 8) {
            setError('Пароль должен содержать минимум 8 символов.');
            return;
        }

        if (password !== confirmation) {
            setError('Пароли не совпадают.');
            return;
        }
        if (confirmationRequested && !/^[0-9]{6}$/.test(code)) {
            setError('Введи шестизначный код из письма.');
            return;
        }

        submitting.current = true;
        setLoading(true);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 90_000);

        try {
            const endpoint = confirmationRequested ? '/auth/register/confirm' : '/auth/register';
            const response = await fetch(API_URL + endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(confirmationRequested
                    ? { email: email.trim(), password, code }
                    : { name: name.trim(), email: email.trim(), password }),
                signal: controller.signal,
            });

            if (response.status === 422) {
                throw new Error(
                    'Проверь формат email, имя и требования к паролю.',
                );
            }

            if (!response.ok) {
                const body = await response.json().catch(() => null);
                throw new Error(typeof body?.detail === 'string' ? body.detail : 'Не удалось завершить регистрацию.');
            }

            if (!confirmationRequested && response.status === 202) {
                setConfirmationRequested(true);
                return;
            }

            setPassword('');
            setConfirmation('');
            setCreated(true);
        } catch (err) {
            setError(
                controller.signal.aborted
                    ? 'Ответ сервера не получен вовремя. Аккаунт мог создаться — попробуй войти.'
                    : err instanceof TypeError
                        ? 'Не удалось получить ответ сервера. Аккаунт мог создаться — проверь вход перед повторной регистрацией.'
                        : err instanceof Error
                            ? err.message
                            : 'Не удалось создать аккаунт.',
            );
        } finally {
            clearTimeout(timeout);
            submitting.current = false;
            setLoading(false);
        }
    }

    return (
        <SafeAreaView style={styles.safeArea}>
            <ScreenBackdrop />
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <ScrollView
                    contentContainerStyle={styles.content}
                    keyboardShouldPersistTaps="handled"
                >
                    <Reveal style={styles.card}>
                        <AuthBrand />

                        {created ? (
                            <>
                                <Text style={styles.title}>Аккаунт создан</Text>
                                <Text style={styles.description}>
                                    Теперь можешь войти с указанными email и паролем.
                                </Text>

                                <Link href="/login" asChild>
                                    <MotionPressable
                                        accessibilityRole="button"
                                        style={styles.button}
                                    >
                                        <Text style={styles.buttonText}>Перейти ко входу</Text>
                                    </MotionPressable>
                                </Link>
                            </>
                        ) : (
                            <>
                                <Text style={styles.title}>{ui.signUp}</Text>
                                <Text style={styles.description}>
                                    Начни заботиться о своих привычках вместе со SmartHealth.
                                </Text>

                                <Text style={styles.label}>{ui.name}</Text>
                                <TextInput
                                    accessibilityLabel="Имя"
                                    style={styles.input}
                                    placeholder="Как тебя зовут?"
                                    placeholderTextColor={palette.muted}
                                    autoComplete="name"
                                    textContentType="name"
                                    value={name}
                                    onChangeText={setName}
                                    editable={!loading && !confirmationRequested}
                                />

                                <Text style={styles.label}>Email</Text>
                                <TextInput
                                    accessibilityLabel="Email"
                                    style={styles.input}
                                    placeholder="name@example.com"
                                    placeholderTextColor={palette.muted}
                                    keyboardType="email-address"
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="email"
                                    textContentType="emailAddress"
                                    value={email}
                                    onChangeText={setEmail}
                                    editable={!loading && !confirmationRequested}
                                />

                                <Text style={styles.label}>{ui.password}</Text>
                                <PasswordField
                                    accessibilityLabel="Пароль"
                                    style={styles.input}
                                    placeholder={ui.t("Минимум 8 символов")}
                                    placeholderTextColor={palette.muted}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="new-password"
                                    textContentType="newPassword"
                                    value={password}
                                    onChangeText={setPassword}
                                    editable={!loading}
                                />

                                <Text style={styles.label}>{ui.confirmPassword}</Text>
                                <PasswordField
                                    accessibilityLabel="Подтверждение пароля"
                                    style={styles.input}
                                    placeholder={ui.t("Введи пароль ещё раз")}
                                    placeholderTextColor={palette.muted}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="new-password"
                                    textContentType="newPassword"
                                    value={confirmation}
                                    onChangeText={setConfirmation}
                                    editable={!loading}
                                    returnKeyType="go"
                                    onSubmitEditing={() => void handleRegister()}
                                />

                                {error ? (
                                    <Text accessibilityRole="alert" style={styles.error}>
                                        {error}
                                    </Text>
                                ) : null}

                                {confirmationRequested && <>
                                    <Text style={styles.description}>Если регистрация доступна, придёт шестизначный код. Он действует 10 минут.</Text>
                                    <TextInput accessibilityLabel={ui.t("Код из письма")} value={code} onChangeText={setCode}
                                        keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode"
                                        maxLength={6} editable={!loading} placeholder={ui.t("Шестизначный код")} style={styles.input} />
                                    <Pressable accessibilityRole="button" disabled={loading} onPress={() => {
                                        setCode(''); setConfirmationRequested(false); setError('');
                                    }}><Text style={styles.link}>{ui.t("Запросить новый код")}</Text></Pressable>
                                </>}

                                <MotionPressable
                                    accessibilityRole="button"
                                    disabled={loading}
                                    onPress={() => void handleRegister()}
                                    style={[
                                        styles.button,
                                        loading && styles.disabled,
                                    ]}
                                >
                                    {loading ? (
                                        <ActivityIndicator color="#FFFFFF" />
                                    ) : (
                                        <Text style={styles.buttonText}>{confirmationRequested ? 'Подтвердить email' : 'Получить код регистрации'}</Text>
                                    )}
                                </MotionPressable>

                                <Link href="/login" style={styles.link}>{ui.t("Уже есть аккаунт? Войти")}</Link>
                            </>
                        )}
                    </Reveal>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    safeArea: {
        flex: 1,
        backgroundColor: palette.background,
    },
    content: {
        flexGrow: 1,
        justifyContent: 'center',
        padding: 24,
    },
    card: {
        width: '100%',
        maxWidth: 440,
        alignSelf: 'center',
        backgroundColor: palette.surface,
        borderRadius: 22,
        padding: 22,
        boxShadow: '0 16px 44px #02090966',
        borderWidth: 1,
        borderColor: palette.border,
    },
    title: {
        color: palette.text,
        fontSize: 28,
        fontWeight: '800',
        marginBottom: 12,
    },
    description: {
        color: palette.muted,
        fontSize: 15,
        lineHeight: 23,
    },
    label: {
        color: palette.text,
        fontSize: 14,
        fontWeight: '600',
        marginTop: 20,
        marginBottom: 8,
    },
    input: {
        minHeight: 52,
        borderWidth: 1,
        borderColor: palette.border,
        borderRadius: 14,
        paddingHorizontal: 15,
        paddingVertical: 13,
        fontSize: 16,
        color: palette.text,
        backgroundColor: palette.surfaceRaised,
    },
    button: {
        backgroundImage: primaryGradient,
        minHeight: 54,
        backgroundColor: palette.emerald,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 15,
        marginTop: 24,
    },
    buttonText: {
        color: palette.text,
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'center',
    },
    disabled: { opacity: 0.65 },
    link: {
        color: palette.accent,
        fontSize: 14,
        textAlign: 'center',
        paddingVertical: 16,
        marginTop: 8,
    },
    error: {
        color: palette.danger,
        backgroundColor: palette.dangerSurface,
        padding: 13,
        borderRadius: 12,
        marginTop: 18,
        lineHeight: 21,
    },
});
