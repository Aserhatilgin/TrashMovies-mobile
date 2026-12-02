import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import { remainingSeconds, type DailyGameAttempt } from '../../features/daily-game/model';
import type { DailyGameQuestionPackage } from '../../features/daily-game/questionPackage';

export function DailyGameQuestion({ questionPackage, attempt, now, busy, onAnswer }: {
  questionPackage: DailyGameQuestionPackage;
  attempt: DailyGameAttempt; now: number; busy: boolean; onAnswer: (option: number) => void;
}) {
  const index = attempt.answers.length;
  const { game, copy } = questionPackage;
  const question = copy.questions[game.questions[index].id];
  const seconds = remainingSeconds(attempt, now);
  const locked = busy || seconds === 0 || now - (attempt.answers.at(-1)?.answeredAt ?? -Infinity) < game.answerLockMs;
  return <ScrollView contentContainerStyle={styles.content}>
    <Text style={[styles.film, { color: theme.mutedText }]}>{copy.film}</Text>
    <View style={styles.progress}>
      <Text testID="daily-game-progress" style={[styles.label, { color: theme.text }]}>
        {lang.dailyGame.progress.replace('{current}', String(index + 1)).replace('{total}', String(game.questions.length))}
      </Text>
      <Text testID="daily-game-timer" style={[styles.label, { color: seconds <= 10 ? theme.primary : theme.text }]}>
        {lang.dailyGame.remaining.replace('{seconds}', String(seconds))}
      </Text>
    </View>
    <View style={[styles.track, { backgroundColor: theme.inputBorder }]}>
      <View style={[styles.fill, { backgroundColor: theme.primary, width: `${index / game.questions.length * 100}%` }]} />
    </View>
    <Text accessibilityRole="header" testID="daily-game-question" style={[styles.prompt, { color: theme.text }]}>{question.prompt}</Text>
    <View key={index} style={styles.options}>
      {question.options.map((option, optionIndex) => <Pressable key={optionIndex} testID={`daily-game-option-${optionIndex}`}
        accessibilityRole="button" disabled={locked} onPress={() => onAnswer(optionIndex)}
        style={({ pressed }) => [styles.option, { backgroundColor: theme.inputBg, borderColor: pressed ? theme.primary : theme.inputBorder, opacity: locked ? 0.5 : 1 }]}>
        <Text style={[styles.optionText, { color: theme.text }]}>{option}</Text>
      </Pressable>)}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 22 }, film: { fontSize: 18, fontWeight: '700' },
  progress: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }, label: { fontSize: 15, fontWeight: '600' },
  track: { height: 5, borderRadius: 3, overflow: 'hidden' }, fill: { height: 5 },
  prompt: { fontSize: 25, fontWeight: '800', lineHeight: 34, marginVertical: 12 }, options: { gap: 14 },
  option: { minHeight: 64, justifyContent: 'center', padding: 18, borderRadius: 14, borderWidth: 1 }, optionText: { fontSize: 18, lineHeight: 25, fontWeight: '600' },
});
