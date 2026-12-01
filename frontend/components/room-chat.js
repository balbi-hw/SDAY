import { createChatPanel } from './chat-panel.js';
import { chatRanks } from '../lib/chat-ranks.js';
import { remainingChatCooldown } from '../live-state.js';

/** Both host and players view the same room history and input-mode transitions. */
export function createRoomChat({ state, actions, existingPanel }) {
  const cooldownSeconds = remainingChatCooldown(state) || 0;
  return createChatPanel({
    enabled:
      state.role === 'player' &&
      state.connected &&
      !state.busy &&
      cooldownSeconds === 0 &&
      (state.chatMode === 'CHAT' || state.chatMode === 'ANSWER'),
    inputEnabled:
      state.role === 'player' &&
      state.connected &&
      (state.chatMode === 'CHAT' || state.chatMode === 'DISABLED' || state.chatMode === 'ANSWER'),
    onSubmit: actions.addAnswer,
    existingPanel,
    mode: state.chatMode,
    recentChats: state.recentChats,
    currentPlayerId: state.playerId,
    ranks: chatRanks(state),
    onPlayerClick: actions.openChatHistory,
    cooldownSeconds,
  });
}
