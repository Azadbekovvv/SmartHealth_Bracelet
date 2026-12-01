
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { API_URL } from '../session';


export default function ForgotPasswordScreen() {
    const [step, setStep] = useState(1);
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [resendUntil, setResendUntil] = useState(0);
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        if (!resendUntil) return;

        function updateTimer() {
            setSeconds(
                Math.max(
                    0,
                    Math.ceil((resendUntil - Date.now()) / 1000)
                )
            );
        }

        updateTimer();

        const timer = setInterval(updateTimer, 1000);

        return () => clearInterval(timer);
    }, [resendUntil]);

    async function sendCode() {
        if (loading || seconds > 0) return;

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            setError('Введи корректный email.');
            return;
        }

        setLoading(true);
        setError('');

        const controller = new AbortController();
        const timeout = setTimeout(
            () => controller.abort(),
            90_000
        );

        try {
            const response = await fetch(
                `${API_URL}/auth/forgot-password`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        email: email.trim().toLowerCase(),
                    }),
                    signal: controller.signal,
                }
            );

            if (!response.ok) {
                throw new Error(
                    'Не удалось отправить запрос. Попробуй ещё раз.'
                );
            }

            setCode('');
            setSeconds(60);
            setResendUntil(Date.now() + 60_000);
            setStep(2);
        } catch (err) {
            setError(
                controller.signal.aborted
                    ? 'Сервер долго не отвечает.'
                    : err instanceof Error
                        ? err.message
                        : 'Ошибка подключения к серверу.'
            );
        } finally {
            clearTimeout(timeout);
            setLoading(false);
        }
    }

    function continueToPassword() {
        setError('');

        if (!/^[0-9]{6}$/.test(code)) {
            setError('Введи шестизначный код.');
            return;
        }

        setStep(3);
    }

    async function resetPassword() {
        if (loading) return;

        setError('');

        if (password.length < 8 || password.length > 128) {
            setError('Пароль должен содержать от 8 до 128 символов.');
            return;
        }

        if (password !== confirmPassword) {
            setError('Пароли не совпадают.');
            return;
        }

        setLoading(true);

        const controller = new AbortController();
        const timeout = setTimeout(
            () => controller.abort(),
            90_000
        );

        try {
            const response = await fetch(
                `${API_URL}/auth/reset-password`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        email: email.trim().toLowerCase(),
                        code,
                        new_password: password,
                    }),
                    signal: controller.signal,
                }
            );

            if (response.status === 400) {
                setStep(2);
                setCode('');
                setError('Код неверный или недействительный.');
                return;
            }

            if (!response.ok) {
                throw new Error('Не удалось изменить пароль.');
            }

            setPassword('');
            setConfirmPassword('');
            setCode('');
            setShowPassword(false);
            setStep(4);
        } catch (err) {
            setError(
                controller.signal.aborted
                    ? 'Сервер долго не отвечает.'
                    : err instanceof Error
                        ? err.message
                        : 'Ошибка подключения к серверу.'
            );
        } finally {
            clearTimeout(timeout);
            setLoading(false);
        }
    }

    const titles = [
        'Забыли пароль?',
        'Проверь почту',
        'Новый пароль',
        'Пароль изменён!',
    ];

    const descriptions = [
        'Введи email своего аккаунта SmartHealth.',
        `Если аккаунт существует, код отправлен на ${email}.`,
        'Придумай новый надёжный пароль.',
        'Теперь ты можешь войти в свой аккаунт с новым паролем.',
    ];

    return (
        <SafeAreaView style={styles.safeArea}>
            <KeyboardAvoidingView
                style={styles.flex}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <ScrollView
                    contentContainerStyle={styles.content}
                    keyboardShouldPersistTaps="handled"
                >
                    <View style={styles.card}>
                        <Text style={styles.brand}>
                            ♡ SmartHealth
                        </Text>

                        <View style={styles.progress}>
                            {[1, 2, 3, 4].map((item) => (
                                <View
                                    key={item}
                                    style={[
                                        styles.progressItem,
                                        item <= step && styles.progressActive,
                                    ]}
                                />
                            ))}
                        </View>

                        {step === 4 && (
                            <View style={styles.successCircle}>
                                <Text style={styles.successIcon}>✓</Text>
                            </View>
                        )}

                        <Text style={styles.title}>
                            {titles[step - 1]}
                        </Text>

                        <Text style={styles.description}>
                            {descriptions[step - 1]}
                        </Text>

                        {step === 1 && (
                            <>
                                <Text style={styles.label}>Email</Text>

                                <TextInput
                                    style={styles.input}
                                    accessibilityLabel="Email"
                                    placeholder="name@example.com"
                                    placeholderTextColor="#82938E"
                                    keyboardType="email-address"
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="email"
                                    value={email}
                                    onChangeText={setEmail}
                                    editable={!loading}
                                />
                            </>
                        )}

                        {step === 2 && (
                            <>
                                <Text style={styles.label}>
                                    Код подтверждения
                                </Text>

                                <TextInput
                                    style={[styles.input, styles.codeInput]}
                                    accessibilityLabel="Код подтверждения"
                                    placeholder="000000"
                                    placeholderTextColor="#82938E"
                                    keyboardType="number-pad"
                                    textContentType="oneTimeCode"
                                    maxLength={6}
                                    value={code}
                                    onChangeText={(value) =>
                                        setCode(value.replace(/[^0-9]/g, ''))
                                    }
                                    editable={!loading}
                                />

                                <Text style={styles.note}>
                                    Код действителен 10 минут.
                                </Text>

                                <Pressable
                                    disabled={seconds > 0 || loading}
                                    onPress={() => void sendCode()}
                                    style={styles.secondaryButton}
                                >
                                    <Text
                                        style={[
                                            styles.link,
                                            (seconds > 0 || loading) &&
                                            styles.muted,
                                        ]}
                                    >
                                        {seconds > 0
                                            ? `Отправить повторно через ${seconds} сек.`
                                            : 'Отправить код повторно'}
                                    </Text>
                                </Pressable>
                            </>
                        )}

                        {step === 3 && (
                            <>
                                <Text style={styles.label}>
                                    Новый пароль
                                </Text>

                                <TextInput
                                    style={styles.input}
                                    accessibilityLabel="Новый пароль"
                                    placeholder="Минимум 8 символов"
                                    placeholderTextColor="#82938E"
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoComplete="new-password"
                                    maxLength={128}
                                    value={password}
                                    onChangeText={setPassword}
                                    editable={!loading}
                                />

                                <Text style={styles.label}>
                                    Повтори пароль
                                </Text>

                                <TextInput
                                    style={styles.input}
                                    accessibilityLabel="Повтори пароль"
                                    placeholder="Повтори новый пароль"
                                    placeholderTextColor="#82938E"
                                    secureTextEntry={!showPassword}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    maxLength={128}
                                    value={confirmPassword}
                                    onChangeText={setConfirmPassword}
                                    editable={!loading}
                                />

                                <Pressable
                                    style={styles.passwordToggle}
                                    onPress={() =>
                                        setShowPassword((value) => !value)
                                    }
                                >
                                    <Text style={styles.link}>
                                        {showPassword
                                            ? 'Скрыть пароль'
                                            : 'Показать пароль'}
                                    </Text>
                                </Pressable>
                            </>
                        )}

                        {error ? (
                            <Text
                                accessibilityRole="alert"
                                style={styles.error}
                            >
                                {error}
                            </Text>
                        ) : null}

                        <Pressable
                            accessibilityRole="button"
                            disabled={loading || (step === 1 && seconds > 0)}
                            style={[
                                styles.button,
                                (loading || (step === 1 && seconds > 0)) &&
                                styles.disabled,
                            ]}
                            onPress={() => {
                                if (step === 1) void sendCode();
                                if (step === 2) continueToPassword();
                                if (step === 3) void resetPassword();
                                if (step === 4) router.replace('/login');
                            }}
                        >
                            {loading ? (
                                <ActivityIndicator color="#FFFFFF" />
                            ) : (
                                <Text style={styles.buttonText}>
                                    {[
                                        'Получить код',
                                        'Продолжить',
                                        'Сохранить пароль',
                                        'Войти',
                                    ][step - 1]}
                                </Text>
                            )}
                        </Pressable>

                        {step < 4 && (
                            <Pressable
                                disabled={loading}
                                style={styles.secondaryButton}
                                onPress={() => {
                                    setError('');

                                    if (step === 3) {
                                        setStep(2);
                                    } else {
                                        router.replace('/login');
                                    }
                                }}
                            >
                                <Text style={styles.link}>
                                    {step === 3
                                        ? 'Назад к вводу кода'
                                        : 'Вернуться ко входу'}
                                </Text>
                            </Pressable>
                        )}
                    </View>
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
        backgroundColor: '#F4F8F7',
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
        backgroundColor: '#FFFFFF',
        borderRadius: 28,
        padding: 24,
        borderWidth: 1,
        borderColor: '#E1ECE7',
    },
    brand: {
        fontSize: 25,
        fontWeight: '800',
        color: '#087F70',
        marginBottom: 32,
    },
    title: {
        fontSize: 28,
        fontWeight: '800',
        color: '#163442',
        marginBottom: 12,
    },
    description: {
        fontSize: 15,
        lineHeight: 23,
        color: '#6C7F87',
    },
    label: {
        fontSize: 14,
        fontWeight: '600',
        color: '#34534F',
        marginTop: 22,
        marginBottom: 9,
    },
    input: {
        minHeight: 52,
        borderWidth: 1,
        borderColor: '#D8E5DF',
        borderRadius: 14,
        paddingHorizontal: 15,
        paddingVertical: 13,
        fontSize: 16,
        color: '#163442',
        backgroundColor: '#FAFCFB',
    },
    codeInput: {
        fontSize: 28,
        fontWeight: '700',
        letterSpacing: 10,
        textAlign: 'center',
    },
    button: {
        minHeight: 54,
        backgroundColor: '#087F70',
        borderRadius: 15,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 15,
        marginTop: 24,
    },
    buttonText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'center',
    },
    link: {
        color: '#087F70',
        fontWeight: '600',
        fontSize: 13,
        textAlign: 'center',
    },
    secondaryButton: {
        paddingVertical: 16,
        alignItems: 'center',
    },
    passwordToggle: {
        alignSelf: 'flex-end',
        paddingVertical: 14,
    },
    disabled: {
        opacity: 0.65,
    },
    muted: {
        color: '#82938E',
    },
    error: {
        color: '#A93434',
        backgroundColor: '#FFF0F0',
        padding: 13,
        borderRadius: 12,
        fontSize: 14,
        lineHeight: 21,
        marginTop: 16,
    },
    note: {
        color: '#73867F',
        fontSize: 13,
        lineHeight: 20,
        marginTop: 12,
    },
    progress: {
        flexDirection: 'row',
        gap: 6,
        marginBottom: 24,
    },
    progressItem: {
        flex: 1,
        height: 4,
        borderRadius: 4,
        backgroundColor: '#E1ECE7',
    },
    progressActive: {
        backgroundColor: '#087F70',
    },
    successCircle: {
        width: 76,
        height: 76,
        borderRadius: 38,
        backgroundColor: '#E6F3EC',
        justifyContent: 'center',
        alignItems: 'center',
        alignSelf: 'center',
        marginBottom: 24,
    },
    successIcon: {
        fontSize: 40,
        color: '#087F70',
        fontWeight: '700',
    },
});
