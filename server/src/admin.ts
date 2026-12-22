import type { AdminCommand, RobotKind } from '@overclock/shared';

/** What an admin command is allowed to do to the room. */
export interface AdminActions {
  endMatch(): boolean;
  kick(targetId: string): string | null;
  /** Test cheats. Return the message for the host. */
  give(defId: string, tier: number | undefined, count: number): string;
  hurt(amount: number): string;
  teleport(x: number, y: number, z: number): string;
  /** Phase 4 test cheat: your next fusion is a jackpot. */
  luck(): string;
  /** Phase 6 test cheats: a robot in front of you; robots on/off/clear. */
  spawnRobot(kind: RobotKind): string;
  robots(mode: 'on' | 'off' | 'clear'): string;
  /** Phase 8 test cheat: seconds until the match ends. */
  time(seconds: number): string;
}

/**
 * Host-only commands. Room.ts checks that the sender IS the host before
 * calling this; this file only decides what each command does and what to
 * tell the host. Keeping the "who may" check and the "what happens" code apart
 * makes it hard to add a new command and forget the permission check.
 */
export function runAdminCommand(command: AdminCommand, actions: AdminActions): string {
  switch (command.command) {
    case 'endMatch':
      return actions.endMatch() ? 'Match ended by the host.' : 'No match is running.';
    case 'kick': {
      const kickedName = actions.kick(command.targetId);
      return kickedName === null
        ? 'No such player (or you tried to kick yourself).'
        : `Kicked ${kickedName}.`;
    }
    case 'give':
      return actions.give(command.defId, command.tier, command.count ?? 1);
    case 'hurt':
      return actions.hurt(command.amount);
    case 'tp':
      return actions.teleport(command.x, command.y, command.z);
    case 'luck':
      return actions.luck();
    case 'spawnRobot':
      return actions.spawnRobot(command.kind);
    case 'robots':
      return actions.robots(command.mode);
    case 'time':
      return actions.time(command.seconds);
  }
}
