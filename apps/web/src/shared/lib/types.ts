import type { Role, RoomStatus, RoomType } from '@screem/shared';

export type { Role, RoomStatus, RoomType };

/** Contrato da API: docs/backend/api-rest.md. */

export interface User {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  /** Admin geral (dono do Screen): modera qualquer pessoa, inclusive outros admins. */
  owner?: boolean;
}

export interface Room {
  id: string;
  type: RoomType;
  status: RoomStatus;
  title: string;
  description: string | null;
  voiceChannelId: string | null;
  startsAt: string | null;
  openedAt: string | null;
  endedAt: string | null;
  createdBy: string;
  maxParticipants: number;
  lectureMode: boolean;
  /** Tela travada: só o palco (e o admin) compartilha tela; câmera segue livre. */
  screenLock: boolean;
  /** Quem a administração fixou em destaque para todos. */
  spotlightId: string | null;
  /** Só lives: em uso (ACTIVE) ou em espera (IDLE; ativa quando alguém entra pelo link). */
  mediaState: 'ACTIVE' | 'IDLE';
  participantCount: number;
  url: string;
}

export interface Reminder {
  minutesBefore: number;
  sent: boolean;
}

export interface Meeting extends Room {
  /** Já foi divulgada no canal de avisos? */
  announced: boolean;
  allowedRoleIds: string[];
  reminders: Reminder[];
}

export type AccessReason =
  'ROOM_NOT_OPEN' | 'BANNED_FROM_ROOM' | 'ROLE_NOT_ALLOWED' | 'NOT_IN_VOICE' | 'ROOM_FULL';

export interface AccessResult {
  canJoin: boolean;
  reason: AccessReason | null;
  hint: string | null;
  voiceChannelName?: string;
  status?: RoomStatus;
  startsAt?: string | null;
  expiresAt?: string | null;
  maxParticipants?: number;
}

export type MediaSource = 'microphone' | 'camera' | 'screen_share' | 'screen_share_audio';

export interface JoinResult {
  livekit: { url: string; token: string };
  participant: { identity: string; name: string; role: Role };
  permissions: { canPublish: boolean; canPublishSources: MediaSource[]; canModerate: boolean };
  room: { id: string; lectureMode: boolean; mediaState: 'ACTIVE' | 'IDLE' };
  /** Este join tirou a live do modo de espera (mostrar "ativando sessão"). */
  sessionActivated: boolean;
}

/** Uma legenda ao vivo (o que alguém acabou de falar). */
export interface Caption {
  userId: string;
  displayName: string;
  text: string;
  final: boolean;
  at: number;
}

/** Mensagem do chat da sala (não é gravada no servidor; fica no navegador até a sala fechar). */
export interface ChatMessage {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  text: string;
  at: string;
}

/** Enquete do topo do chat (ou sugestão esperando a moderação). */
export interface Poll {
  id: string;
  question: string;
  options: { text: string; votes: number }[];
  total: number;
  status: 'pending' | 'open' | 'closed';
  proposedBy: string;
}

/** Resposta de uma ação do chat/enquete (o servidor confirma ou diz por que não). */
/** Quem escreve no chat da sala (só o admin geral muda): todos, só admins ou ninguém. */
export type ChatMode = 'open' | 'admins' | 'off';

export interface ChatAck {
  ok: boolean;
  error?: { code: string; message: string };
}

/** Alguém com a mão levantada (pedindo a palavra) numa reunião. */
export interface RaisedHand {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  at: string;
}

export interface ServerStats {
  days: number;
  from: string;
  to: string;
  livesOpened: number;
  meetingsHeld: number;
  uniqueParticipants: number;
  sessions: number;
  participantMinutes: number;
  avgSessionMinutes: number;
  topPeople: { userId: string; displayName: string; minutes: number }[];
  perDay: { date: string; participants: number; minutes: number }[];
}

export type RecordingMode = 'GRID' | 'SPEAKER' | 'AUDIO' | 'PARTICIPANT' | 'SCREEN';

export interface Recording {
  id: string;
  roomId: string;
  title: string;
  mode: RecordingMode;
  targetUserId: string | null;
  status: 'STARTING' | 'RECORDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'EXPIRED';
  error: string | null;
  sizeBytes: number;
  durationSec: number;
  startedBy: string;
  startedAt: string;
  endedAt: string | null;
  expiresAt: string | null;
  daysLeft: number | null;
  downloaded: boolean;
}

/** Números ao vivo da comunidade (`GET /public/now`, sem login). Só números, ninguém identificado. */
export interface PublicNow {
  /** Pessoas na voz das calls com live agora. */
  inVoice: number;
  /** Salas de live abertas. */
  liveRooms: number;
  /** `false` enquanto o bot do Discord inicia (aí os números vêm zerados). */
  ready: boolean;
}

export interface CallInfo {
  id: string;
  name: string;
  /** Até 30 pessoas (para os avatares); o total está em `memberCount`. */
  members: { userId: string; displayName: string | null; avatarUrl: string | null }[];
  /** Total de pessoas na voz do Discord. Ausente em API antiga: use `callSize`. */
  memberCount?: number;
  roomId: string | null;
  mediaState: 'ACTIVE' | 'IDLE' | null;
  /** Pessoas dentro da sala do Screen (não na voz do Discord); `null` sem sala. */
  roomParticipants: number | null;
}

export interface Participant {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: Role;
  joinedAt: string;
  isSpeaker: boolean;
  mutedByModeration: boolean;
  mutedSources: MediaSource[];
}

export interface MeetingReport {
  durationMinutes: number;
  peakParticipants: number;
  attendees: {
    userId: string;
    displayName: string;
    joinedAt: string;
    leftAt: string;
    minutes: number;
  }[];
}

export interface Settings {
  guildId: string;
  liveCategoryId: string | null;
  liveTextChannelId: string | null;
  announceChannelId: string | null;
  adminRoleIds: string[];
  modRoleIds: string[];
  meetingAllowedRoleIds: string[];
  maxParticipantsLive: number;
  graceSeconds: number;
  liveChannelIds: string[];
  logChannelId: string | null;
  mentionRoleId: string | null;
  emptyLiveEndSeconds: number | null;
  idleSessionMinutes: number;
  activationGraceMinutes: number;
}

export interface GuildChannel {
  id: string;
  name: string;
  kind: 'voice' | 'text' | 'category';
  parentId: string | null;
}

export interface GuildRole {
  id: string;
  name: string;
  color: number;
  position: number;
}

export interface PanelUser {
  userId: string;
  role: 'ADMIN' | 'MOD';
  note: string | null;
  addedBy: string;
  addedAt: string;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  inServer: boolean;
}

export type SettingsPatch = Partial<Omit<Settings, 'guildId'>>;

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  targetId: string | null;
  roomId: string | null;
  action: string;
  reason: string | null;
  meta: Record<string, unknown>;
}

export interface Page {
  next: string | null;
  limit: number;
}

/** Eventos do Socket.IO (docs/backend/eventos-socketio.md). */
export type EndReason =
  'ENDED_BY_MOD' | 'ENDED_BY_ADMIN' | 'VOICE_EMPTY' | 'MEETING_FINISHED' | 'CANCELED';

export type LeaveReason =
  'LEFT' | 'LEFT_VOICE' | 'KICKED' | 'BANNED' | 'DISCONNECTED' | 'ROOM_ENDED' | 'SESSION_IDLE';

export interface ModerationAction {
  roomId: string;
  action: 'MUTED' | 'UNMUTED' | 'KICKED' | 'BANNED';
  by: string;
  reason: string | null;
  sources?: MediaSource[];
  expiresAt?: string | null;
}
