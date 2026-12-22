import { AbilityBuilder, createMongoAbility, type MongoAbility } from "@casl/ability";
import type { AuthContext } from "@/server/auth/session";

export type AppAbility = MongoAbility<[string, string]>;

export function parsePermission(permission: string): { action: string; subject: string } {
  const [subject, action] = permission.split(":");
  return {
    subject: subject || "all",
    action: action || "manage",
  };
}

export function defineAbilityFor(ctx: Pick<AuthContext, "role" | "permissions">): AppAbility {
  const { can, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  if (ctx.role === "director") {
    can("manage", "all");
    return build();
  }

  for (const permission of ctx.permissions) {
    const { action, subject } = parsePermission(permission);
    can(action, subject);
  }

  return build();
}

export function abilityAllows(
  ctx: Pick<AuthContext, "role" | "permissions">,
  permission: string
): boolean {
  const ability = defineAbilityFor(ctx);
  const { action, subject } = parsePermission(permission);
  return ability.can(action, subject) || ability.can("manage", "all");
}
