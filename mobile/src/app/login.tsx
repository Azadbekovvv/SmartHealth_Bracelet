import { AuthBrand, PasswordField } from '../components/auth-fields';
import { MotionPressable, Reveal } from '../components/smarthealth-motion';
import { ScreenBackdrop } from '../components/screen-backdrop';
import { palette, primaryGradient } from '../smarthealth-theme';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { homeHref } from '../main-navigation';
import { API_URL, saveToken } from '../session';
import GoogleButton from '../components/google-button';



type Profile = {
    id: number;
    name: string;
    email: string;
};

export default function LoginScreen() {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [profile, setProfile] = useState<Profile | null>(null);

    async function handleLogin() {
        if (loading) return;

        if (!email.trim() || !password) {
            setError('Введи email и пароль.');
            return;
        }

        setLoading(true);
        setError('');

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 90_000);

        try {
            console.log('SMARTHEALTH LOGIN API:', API_URL);
            const response = await fetch(`${API_URL}/auth/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email: email.trim(),
                    password,
                }),
                signal: controller.signal,
            });

            if (response.status === 400 || response.status === 401) {
                throw new Error('Неверный email или пароль.');
            }

            if (response.status === 422) {
                throw new Error('Проверь формат email и пароль.');
            }

            if (!response.ok) {
                throw new Error(`Ошибка входа: ${response.status}.`);
            }

            const data = await response.json();

            if (
                typeof data.access_token !== 'string' ||
                !data.access_token
            ) {
                throw new Error('Сервер не вернул токен доступа.');
            }

            const profileResponse = await fetch(`${API_URL}/auth/me`, {
                headers: {
                    Authorization: `Bearer ${data.access_token}`,
                },
                signal: controller.signal,
            });

            if (!profileResponse.ok) {
                throw new Error('Не удалось загрузить профиль.');
            }

            const user = await profileResponse.json();

            if (
                typeof user.id !== 'number' ||
                typeof user.name !== 'string' ||
                typeof user.email !== 'string'
            ) {
                throw new Error('Неожиданный формат профиля.');
            }

            saveToken(data.access_token);
            setPassword('');
            setShowPassword(false);
            router.replace(homeHref);
        } catch (err) {
            if (controller.signal.aborted) {
                setError('Сервер долго не отвечает. Попробуй ещё раз.');
            } else if (err instanceof TypeError) {
                setError(
                    'Не удалось соединиться с API. Возможна проблема сети или CORS.',
                );
            } else if (err instanceof Error) {
                setError(err.message);
            } else {
                setError('Не удалось войти.');
            }
        } finally {
            clearTimeout(timeout);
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

                        {profile ? (
                            <>
                                <Text style={styles.title}>Вход выполнен</Text>

                                <Text style={styles.description}>
                                    Сервер подтвердил твой аккаунт.
                                </Text>

                                <View style={styles.profileBox}>
                                    <Text style={styles.name}>{profile.name}</Text>
                                    <Text style={styles.description}>
                                        {profile.email}
                                    </Text>
                                </View>

                                <Text style={styles.note}>
                                    Подключение входа проверено. Следующим шагом
                                    свяжем авторизацию с главной страницей.
                                </Text>

                                <MotionPressable
                                    accessibilityRole="button"
                                    style={styles.button}
                                    onPress={() => {
                                        setProfile(null);
                                        setError('');
                                    }}
                                >
                                    <Text style={styles.buttonText}>
                                        Вернуться ко входу
                                    </Text>
                                </MotionPressable>
                            </>
                        ) : (
                            <>
                                <Text style={styles.title}>С возвращением</Text>

                                <Text style={styles.description}>
                                    Войди в свой аккаунт SmartHealth.
                                </Text>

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
                                    textContentType="username"
                                    value={email}
                                    onChangeText={setEmail}
                                    editable={!loading}
                                />

                                <Text style={styles.label}>Пароль</Text>

                                <PasswordField
                                    accessibilityLabel="Пароль"
                                    style={styles.input}
                                    placeholder="Твой пароль"
                                    placeholderTextColor={palette.muted}
                                    visibility={{ visible: showPassword, toggle: () => setShowPassword((value) => !value) }}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="current-password"
                                    textContentType="password"
                                    value={password}
                                    onChangeText={setPassword}
                                    editable={!loading}
                                    onSubmitEditing={() => void handleLogin()}
                                    returnKeyType="go"
                                />

                                {!loading && <GoogleButton onToken={async (token) => {
                                    const response = await fetch(API_URL + '/auth/me', {
                                        headers: { Authorization: 'Bearer ' + token },
                                    });
                                    if (!response.ok) throw new Error('Не удалось загрузить профиль.');
                                    saveToken(token);
                                    setPassword('');
                                    router.replace(homeHref);
                                }} />}

                                <Link
                                    href="/forgot-password"
                                    style={styles.forgotLink}
                                >
                                    Забыли пароль?
                                </Link>

                                {error ? (
                                    <Text
                                        accessibilityRole="alert"
                                        style={styles.error}
                                    >
                                        {error}
                                    </Text>
                                ) : null}

                                <MotionPressable
                                    accessibilityRole="button"
                                    disabled={loading}
                                    onPress={() => void handleLogin()}
                                    style={[
                                        styles.button,
                                        loading && styles.disabled,
                                    ]}
                                >
                                    {loading ? (
                                        <ActivityIndicator color="#FFFFFF" />
                                    ) : (
                                        <Text style={styles.buttonText}>Войти</Text>
                                    )}
                                </MotionPressable>

                                {loading ? (
                                    <Text style={styles.note}>
                                        Подключаемся к серверу. Первый ответ может
                                        занять некоторое время.
                                    </Text>
                                ) : null}

                                <Link href="/register" style={styles.registerLink}>
                                    Нет аккаунта? Зарегистрироваться
                                </Link>
                            </>
                        )}
                    </Reveal>
                </ScrollView>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    flex: {
        flex: 1,
    },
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
        fontSize: 28,
        fontWeight: '800',
        color: palette.text,
        marginBottom: 12,
    },
    description: {
        fontSize: 15,
        lineHeight: 23,
        color: palette.muted,
    },
    label: {
        fontSize: 14,
        fontWeight: '600',
        color: palette.text,
        marginTop: 22,
        marginBottom: 9,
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
    link: {
        color: palette.accent,
        fontWeight: '600',
        fontSize: 13,
    },
    forgotLink: {
        color: palette.accent,
        fontWeight: '600',
        fontSize: 13,
        textAlign: 'right',
        paddingVertical: 10,
        marginBottom: 8,
    },
    registerLink: {
        color: palette.accent,
        textAlign: 'center',
        paddingVertical: 16,
        marginTop: 12,
        fontSize: 14,
    },
    button: {
        backgroundImage: primaryGradient,
        minHeight: 54,
        backgroundColor: palette.emerald,
        borderRadius: 15,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 15,
        marginTop: 14,
    },
    buttonText: {
        color: palette.text,
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'center',
    },
    disabled: {
        opacity: 0.65,
    },
    error: {
        color: palette.danger,
        backgroundColor: palette.dangerSurface,
        padding: 13,
        borderRadius: 12,
        fontSize: 14,
        lineHeight: 21,
    },
    note: {
        color: palette.muted,
        fontSize: 13,
        lineHeight: 20,
        marginTop: 18,
    },
    profileBox: {
        padding: 18,
        backgroundColor: palette.emeraldDark,
        borderRadius: 16,
        marginTop: 24,
        gap: 6,
    },
    name: {
        color: palette.accent,
        fontSize: 20,
        fontWeight: '700',
    },
});
