/**
 * Workspace partagé entre le backend et le frontend.
 *
 * Contient les schémas Zod et les types qui en dérivent avec z.infer.
 * Seul workspace compilé du projet : `npm run build:shared`.
 */

export * from './schemas/auth.js';
export {
  messageAttachmentSchema,
  type MessageAttachment,
  messageTextSchema,
  sendMessageSchema,
  readMessagesSchema,
  sentMessageSchema,
  type SendMessage,
  type SentMessage,
} from './schemas/message-write.js';
export * from './schemas/comments.js';
export {
  privatePageQuerySchema,
  privateConversationParamsSchema,
  privateConversationPageSchema,
  privateMessagePageSchema,
  type PrivatePageQuery,
  type PrivateMessage,
} from './schemas/private-messages.js';
export * from './schemas/publications.js';
export {
  hashtagNameSchema,
  hashtagParamsSchema,
  hashtagPostsQuerySchema,
  hashtagSearchQuerySchema,
  hashtagSearchResponseSchema,
  hashtagTrendingQuerySchema,
  hashtagTrendingResponseSchema,
  type HashtagSearchResponse,
  type HashtagTrendingResponse,
} from './schemas/hashtags.js';
export {
  patchProfileSchema,
  myProfileSchema,
  publicProfileSchema,
  profilePostsQuerySchema,
  profileParamsSchema,
  memberSearchQuerySchema,
  memberSearchResponseSchema,
  type PatchProfile,
  type MyProfile,
  type PublicProfile,
  type MemberSearchResponse,
  type MemberSearchQuery,
} from './schemas/profile.js';
export {
  friendParamsSchema,
  sendFriendRequestSchema,
  sentFriendRequestSchema,
  acceptedFriendSchema,
  friendListQuerySchema,
  friendListSchema,
  friendRequestsQuerySchema,
  friendRequestsSchema,
  type FriendListQuery,
  type FriendRequestsQuery,
  type FriendList,
  type FriendRequests,
  type SentFriendRequest,
  type AcceptedFriend,
} from './schemas/friends.js';
export {
  notificationSchema,
  notificationPageSchema,
  unreadCountSchema,
  type NotificationView,
} from './schemas/notifications.js';
export {
  createReportSchema,
  reportCreatedSchema,
  reportSummarySchema,
  reportPageSchema,
  reportTargetSchema,
  reportDetailSchema,
  type CreateReport,
  type ReportCreated,
  type ReportSummary,
  type ReportPage,
  type ReportTarget,
  type ReportDetail,
} from './schemas/reports.js';
export {
  decisionSchema,
  sanctionsSchema,
  type Decision,
} from './schemas/decisions.js';
export {
  renameConversationSchema,
  createConversationSchema,
  conversationCreatedSchema,
  renamedConversationSchema,
  addMemberSchema,
  addedMemberSchema,
  conversationMemberSchema,
  conversationMessageSchema,
  conversationSummarySchema,
  conversationPageSchema,
  messagePageSchema,
  type CreateConversation,
  type ConversationCreated,
  type ConversationMember,
  type ConversationSummary,
  type ConversationPage,
  type ConversationMessage,
  type MessagePage,
  type RenamedConversation,
  type AddedMember,
} from './schemas/conversations.js';
export {
  MAX_AVATAR_BYTES,
  credentialsSchema,
  credentialsPatchSchema,
  type CredentialsPatch,
  passwordChangeSchema,
  deleteAccountSchema,
  avatarResponseSchema,
} from './schemas/account.js';
export {
  photoEditField,
  photoEditsSchema,
  type PhotoEdits,
} from './schemas/photo-edits.js';

export {
  forgotPasswordSchema,
  resetPasswordSchema,
  forgotPasswordResponseSchema,
  type ForgotPassword,
  type ResetPassword,
  type ForgotPasswordResponse,
} from './schemas/password-reset.js';
