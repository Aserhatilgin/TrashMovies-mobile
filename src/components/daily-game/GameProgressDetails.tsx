import { StyleSheet, Text, View } from 'react-native';
import { currentTheme as theme } from '../../constants/Colors';
import { currentLang as lang } from '../../constants/Translations';
import type { GameProgress } from '../../features/daily-game/scoredGame';

export function GameProgressDetails({ progress, testID }: { progress: GameProgress; testID: string }) {
  return <View style={styles.details}>
    <Text testID={`${testID}-level`} style={[styles.label, { color: theme.text }]}>
      {lang.game.level.replace('{level}', String(progress.level)).replace('{title}', progress.title)}
    </Text>
    <Text testID={`${testID}-next-level`} style={[styles.label, { color: theme.mutedText }]}>
      {progress.nextLevelThreshold === null ? lang.game.maxLevel
        : lang.game.nextLevel.replace('{points}', String(progress.pointsToNextLevel))}
    </Text>
  </View>;
}

const styles = StyleSheet.create({ details: { gap: 4 }, label: { fontSize: 13, lineHeight: 20 } });
