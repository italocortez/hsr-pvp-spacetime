import { table, t } from 'spacetimedb/server';

export const userAchievementColumns = {
    id: t.u32().primaryKey().autoInc(),
    userId: t.u32(),
    achievementId: t.u32(),
    awardedById: t.u32(),
    createdById: t.u32(),
    createdDate: t.timestamp(),
    lastModifiedById: t.u32(),
    lastModifiedDate: t.timestamp(),
};

// S14.5v (A233 item 21): private. A player reads their own titles through view_my_achievements, staff a user's through
// view_admin_user_achievements; others see only the worn title (User.displayedAchievementId, carried by the views).
export const UserAchievement = table({
    name: 'user_achievement',
    public: false,
    indexes: [
        { accessor: 'by_user', algorithm: 'btree', columns: ['userId'] },
        { accessor: 'by_achievement', algorithm: 'btree', columns: ['achievementId'] },
        { accessor: 'by_user_achievement', algorithm: 'btree', columns: ['userId', 'achievementId'] },
    ],
}, userAchievementColumns);
