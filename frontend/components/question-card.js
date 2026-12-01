import { createElement } from '../lib/dom.js';
import { PHASE_LABELS, teamName } from '../live-state.js';
import { roundWinner } from '../lib/answer-celebration.js';

function winnerCard(state, winner) {
  const panel = createElement('section', 'round-winner');
  panel.dataset.team = winner.winnerTeamId;
  const own = state.playerId === winner.winnerPlayerId;
  const teammate = !own && state.teamId === winner.winnerTeamId;
  const title = own ? '내가 정답!' : teammate ? '우리 팀 정답!' : '정답자 등장!';
  const icon = createElement('span', 'round-winner-icon', '✓');
  icon.setAttribute('aria-hidden', 'true');
  const name = createElement('strong', 'round-winner-name', winner.nickname);
  panel.append(
    icon,
    createElement('p', 'round-winner-title', title),
    createElement('span', 'round-winner-team', teamName(winner.winnerTeamId)),
    name,
  );
  if (state.practiceGame) {
    panel.append(createElement('p', 'round-winner-bonus', '★ 메인 게임 첫 문제 선택권 ★'));
  } else if (state.bonusGame) {
    panel.append(createElement('p', 'round-winner-bonus', '★ 보너스 정답자 ★'));
  } else {
    const scores = createElement('div', 'round-winner-scores');
    for (const label of ['팀', '개인']) {
      const score = createElement('div', 'round-winner-score');
      score.append(
        createElement('span', '', label),
        createElement('strong', '', `+${winner.points.toLocaleString('ko-KR')}점`),
      );
      scores.append(score);
    }
    panel.append(scores);
  }
  return panel;
}

export function createQuestionCard({ state, catalog }) {
  const card = createElement('section', 'card question-preview');
  const heading = createElement('div', 'panel-heading');
  const title = createElement('div', '');
  title.append(
    createElement('span', 'eyebrow', 'LIVE QUESTION'),
    createElement('h2', '', '현재 문제'),
  );
  heading.append(title, createElement('span', 'tag', PHASE_LABELS[state.phase]));
  card.append(heading);
  const question = state.selected,
    visible = ['OPEN', 'CLOSED', 'FINISHED'].includes(state.phase);
  if (!question || !visible) {
    const empty = createElement('div', 'question-empty');
    empty.append(
      createElement('span', 'empty-icon', '?'),
      createElement('h3', '', '곧 새로운 문제가 시작돼요'),
      createElement('p', '', '진행자가 문제를 공개할 때까지 기다려주세요.'),
    );
    card.append(empty);
  } else {
    const winner = roundWinner(state);
    if (winner) {
      card.classList.add('has-round-winner');
      card.append(winnerCard(state, winner));
    }
    const prompt = createElement('h3', 'prompt', question.prompt);
    if (question.categoryId === 'C5') {
      card.classList.add('network-question');
      const separator = question.prompt.lastIndexOf('\n');
      if (separator !== -1) {
        prompt.replaceChildren(
          createElement(
            'span',
            'network-question-context',
            question.prompt.slice(0, separator + 1),
          ),
          createElement('span', 'network-question-ask', question.prompt.slice(separator + 1)),
        );
      }
    }
    card.append(
      createElement(
        'p',
        'question-meta',
        `${catalog.categories.find((c) => c.id === question.categoryId).name} · ${question.number}번${state.bonusGame || state.practiceGame ? '' : ` · ${question.points}점`}`,
      ),
      prompt,
    );
    if (question.imageUrl && !question.additionalImageUrl) {
      const image = createElement('img', 'question-image');
      image.alt = '문제에 제시된 이미지';
      image.src = question.imageUrl;
      image.draggable = false;
      card.append(image);
    }
    const galleryUrls = question.additionalImageUrl
      ? [question.imageUrl, question.additionalImageUrl]
      : question.imageUrls;
    if (galleryUrls?.length) {
      card.classList.add('has-question-gallery');
      const gallery = createElement('div', 'question-gallery');
      if (question.additionalImageUrl) gallery.classList.add('question-gallery--two');
      galleryUrls.forEach((url, index) => {
        const image = createElement('img', 'question-gallery-image');
        image.alt = `문제 사진 ${index + 1}`;
        image.src = url;
        image.draggable = false;
        gallery.append(image);
      });
      card.append(gallery);
    }
    if (question.acceptedAnswers)
      card.append(
        createElement('p', 'answer-preview', `정답 · ${question.acceptedAnswers.join(', ')}`),
      );
    if (state.phase === 'CLOSED' && !winner)
      card.append(createElement('p', 'muted', '정답자 없이 라운드가 종료되었습니다.'));
  }
  return card;
}
