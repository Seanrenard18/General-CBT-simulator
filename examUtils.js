// Helper functions for exam logic

function calculateTimeRemaining(endTime) {
  const now = new Date();
  const remaining = new Date(endTime) - now;
  return Math.max(0, Math.floor(remaining / 1000)); // Convert to seconds
}

function isTimeExpired(endTime) {
  const now = new Date();
  return now >= new Date(endTime);
}

function calculateExamEndTime(durationMinutes) {
  const now = new Date();
  const endTime = new Date(now.getTime() + durationMinutes * 60000);
  return endTime.toISOString();
}

function calculateScore(answers, correctAnswerFn) {
  // answers is an array of { question_id, selected_option }
  let correctCount = 0;

  answers.forEach((answer) => {
    const correctAnswer = correctAnswerFn(answer.question_id);
    if (correctAnswer && answer.selected_option === correctAnswer) {
      correctCount++;
    }
  });

  return correctCount;
}

/**
 * Shuffle questions deterministically using a seed
 * Returns both shuffled questions and the seed used
 */
function shuffleQuestions(questions) {
  // Use timestamp-based seed for deterministic shuffling
  const seed = Date.now();
  const shuffled = [...questions];

  // Seeded random generator (simple linear congruential)
  let current = seed;
  const random = () => {
    current = (current * 9301 + 49297) % 233280;
    return current / 233280;
  };

  // Fisher-Yates shuffle
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  return {
    shuffled,
    seed,
    order: shuffled.map((q) => q.id),
  };
}

module.exports = {
  calculateTimeRemaining,
  isTimeExpired,
  calculateExamEndTime,
  calculateScore,
  shuffleQuestions,
};
