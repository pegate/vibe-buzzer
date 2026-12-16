export function scoreChoiceRound(round, choiceScores, choiceHistory) {
  let rank = 0;
  for (const entry of round.entries) {
    entry.points = 0;
    if (entry.choice !== round.correctChoice) continue;
    rank += 1;
    entry.correctRank = rank;
    entry.points = rank === 1 ? 10 : rank <= 3 ? 8 : 7;
    choiceScores.set(entry.tableId, (choiceScores.get(entry.tableId) || 0) + entry.points);
  }
  choiceHistory.push({
    roundId: round.id, correctChoice: round.correctChoice,
    at: new Date().toISOString(),
    entries: round.entries.map(({tableId,name,choice,ms,points,correctRank}) =>
      ({tableId,name,choice,ms,points,correctRank: correctRank || null})),
  });
  round.scored = true;
}
