import { createElement, createButton } from '../lib/dom.js';
import { teamName } from '../live-state.js';

export function renderQuestionBoard(grid, { state, catalog, onSelect, onWinnerClick }) {
  grid.replaceChildren();
  grid.classList.toggle('bonus-grid', Boolean(state.bonusGame || state.practiceGame));
  catalog.categories.forEach((category, index) => {
    const column = createElement('div', 'category-column');
    const heading = createElement('div', 'category-heading');
    heading.append(
      createElement('span', '', `0${index + 1}`),
      createElement('h3', '', category.name),
    );
    column.append(heading);
    for (const question of catalog.questions
      .filter((q) => q.categoryId === category.id)
      .sort((a, b) => a.number - b.number)) {
      const n = question.number;
      const used = state.used.has(question.id),
        selected = state.selected?.id === question.id;
      const winner = state.questionWinners?.get(question.id);
      const canViewWinner = Boolean(
        winner && onWinnerClick && state.connected && (state.role === 'host' || state.playerId),
      );
      const tile = createButton(
        '',
        `question-tile ${selected ? 'is-selected' : ''} ${used ? 'is-used' : ''} ${winner ? 'has-winner' : ''}`,
        () => (winner ? onWinnerClick(winner, question.id) : onSelect(question)),
        winner
          ? !canViewWinner
          : state.role !== 'host' ||
              !state.connected ||
              state.busy ||
              used ||
              state.phase === 'COUNTDOWN' ||
              state.phase === 'OPEN' ||
              state.phase === 'FINISHED',
      );
      tile.setAttribute(
        'aria-label',
        `${category.name} ${n}번 ${state.practiceGame ? '연습' : state.bonusGame ? '보너스' : `${question.points}점`}${winner ? ` ${teamName(winner.teamId)} ${winner.nickname} 정답 · 채팅 내역 보기` : used ? ' 완료' : ''}`,
      );
      tile.setAttribute('aria-pressed', String(selected));
      tile.dataset.questionId = question.id;
      if (winner) {
        tile.dataset.team = winner.teamId;
        tile.dataset.winnerId = winner.playerId;
        tile.title = `${winner.nickname}님의 채팅 내역 보기`;
        tile.setAttribute('aria-haspopup', 'dialog');
      }
      tile.append(
        createElement(
          'small',
          '',
          winner ? `${teamName(winner.teamId)} 정답 ✓` : used ? '완료 ✓' : `${n}번 문제`,
        ),
        createElement(
          'strong',
          '',
          state.practiceGame ? 'PRACTICE' : state.bonusGame ? 'BONUS' : String(question.points),
        ),
        createElement(
          'span',
          '',
          winner
            ? winner.nickname
            : used
              ? 'PLAYED'
              : state.practiceGame
                ? '음악 퀴즈'
                : state.bonusGame
                  ? '특별 문제'
                  : 'POINTS',
        ),
      );
      column.append(tile);
    }
    grid.append(column);
  });
}
