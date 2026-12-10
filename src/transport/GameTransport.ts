import {
  CreateGameOptions,
  GameAction,
  GameState,
  applyAction,
  chooseAiAction,
  createGame,
} from '../game-core';

export type GameStateListener = (state: GameState) => void;

/**
 * Transport abstraction so the frontend can seamlessly switch between
 * local/hotseat/AI play and remote WebSocket / Colyseus multiplayer later.
 */
export interface GameTransport {
  readonly mode: 'local' | 'remote';
  getState(): GameState;
  dispatch(action: GameAction): void;
  subscribe(listener: GameStateListener): () => void;
  reset(options: CreateGameOptions): void;
  dispose(): void;
}

export class LocalTransport implements GameTransport {
  readonly mode = 'local' as const;
  private state: GameState;
  private listeners = new Set<GameStateListener>();
  private aiTimer: ReturnType<typeof setTimeout> | null = null;
  private aiDelayMs: number;

  constructor(options: CreateGameOptions, aiDelayMs = 850) {
    this.aiDelayMs = aiDelayMs;
    this.state = createGame(options);
    this.scheduleAiIfNeeded();
  }

  getState(): GameState {
    return this.state;
  }

  dispatch(action: GameAction): void {
    this.clearAiTimer();
    this.state = applyAction(this.state, action);
    this.emit();
    this.scheduleAiIfNeeded();
  }

  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(options: CreateGameOptions): void {
    this.clearAiTimer();
    this.state = createGame(options);
    this.emit();
    this.scheduleAiIfNeeded();
  }

  dispose(): void {
    this.clearAiTimer();
    this.listeners.clear();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private clearAiTimer(): void {
    if (this.aiTimer !== null) {
      clearTimeout(this.aiTimer);
      this.aiTimer = null;
    }
  }

  private scheduleAiIfNeeded(): void {
    if (this.state.phase === 'GAME_OVER') return;
    const current = this.state.players[this.state.currentPlayerIndex];
    if (current.type !== 'ai') return;

    this.clearAiTimer();
    this.aiTimer = setTimeout(() => {
      this.aiTimer = null;
      if (this.state.phase === 'GAME_OVER') return;
      const active = this.state.players[this.state.currentPlayerIndex];
      if (active.type !== 'ai') return;

      const action = chooseAiAction(this.state);
      this.state = applyAction(this.state, action);
      this.emit();
      this.scheduleAiIfNeeded();
    }, this.aiDelayMs);
  }
}
