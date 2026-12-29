import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';

export function HistoryFeedback({ error, retry }: { error?: string; retry: () => void }) {
  return (
    <View style={styles.container}>
      {error ? (
        <>
          <Text accessibilityRole="alert" style={styles.message}>{error}</Text>
          <Pressable testID="history-retry" accessibilityRole="button" onPress={retry} style={styles.retry}>
            <Text style={styles.action}>{lang.gameHistory.retry}</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator testID="history-loading" color={theme.primary} accessibilityLabel={lang.gameHistory.loading} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', padding: 24, gap: 8 },
  message: { color: theme.mutedText, textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center' },
  action: { color: theme.primary, fontSize: 16, fontWeight: '700' },
});
