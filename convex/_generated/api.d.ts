/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai from "../ai.js";
import type * as aiChat from "../aiChat.js";
import type * as aiCompare from "../aiCompare.js";
import type * as aiDraft from "../aiDraft.js";
import type * as aiExplain from "../aiExplain.js";
import type * as aiFieldCommand from "../aiFieldCommand.js";
import type * as aiInfer from "../aiInfer.js";
import type * as aiPrefill from "../aiPrefill.js";
import type * as aiRedline from "../aiRedline.js";
import type * as aiRewrite from "../aiRewrite.js";
import type * as aiVariableDetect from "../aiVariableDetect.js";
import type * as aiVision from "../aiVision.js";
import type * as appendAddendum from "../appendAddendum.js";
import type * as certificate from "../certificate.js";
import type * as certificateMutations from "../certificateMutations.js";
import type * as chat from "../chat.js";
import type * as clauseGeneration from "../clauseGeneration.js";
import type * as clauses from "../clauses.js";
import type * as comparisons from "../comparisons.js";
import type * as crons from "../crons.js";
import type * as documents from "../documents.js";
import type * as email from "../email.js";
import type * as emailTemplates from "../emailTemplates.js";
import type * as http from "../http.js";
import type * as identityVerification from "../identityVerification.js";
import type * as lib_conditions from "../lib/conditions.js";
import type * as lib_creatorIdentity from "../lib/creatorIdentity.js";
import type * as lib_fieldValidation from "../lib/fieldValidation.js";
import type * as lib_formulaEvaluator from "../lib/formulaEvaluator.js";
import type * as lib_kbaHash from "../lib/kbaHash.js";
import type * as lib_pdfAddendum from "../lib/pdfAddendum.js";
import type * as lib_pdfExtractText from "../lib/pdfExtractText.js";
import type * as lib_pdfRedlineAppend from "../lib/pdfRedlineAppend.js";
import type * as lib_pdfSurroundingText from "../lib/pdfSurroundingText.js";
import type * as lib_requireAuth from "../lib/requireAuth.js";
import type * as lib_variableSubstitution from "../lib/variableSubstitution.js";
import type * as pdfGeneration from "../pdfGeneration.js";
import type * as redlines from "../redlines.js";
import type * as reminders from "../reminders.js";
import type * as routingEngine from "../routingEngine.js";
import type * as savedSignatures from "../savedSignatures.js";
import type * as sms from "../sms.js";
import type * as smsWebhook from "../smsWebhook.js";
import type * as templateVariableDetectMutations from "../templateVariableDetectMutations.js";
import type * as templates from "../templates.js";
import type * as validators from "../validators.js";
import type * as verify from "../verify.js";
import type * as viewer from "../viewer.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  ai: typeof ai;
  aiChat: typeof aiChat;
  aiCompare: typeof aiCompare;
  aiDraft: typeof aiDraft;
  aiExplain: typeof aiExplain;
  aiFieldCommand: typeof aiFieldCommand;
  aiInfer: typeof aiInfer;
  aiPrefill: typeof aiPrefill;
  aiRedline: typeof aiRedline;
  aiRewrite: typeof aiRewrite;
  aiVariableDetect: typeof aiVariableDetect;
  aiVision: typeof aiVision;
  appendAddendum: typeof appendAddendum;
  certificate: typeof certificate;
  certificateMutations: typeof certificateMutations;
  chat: typeof chat;
  clauseGeneration: typeof clauseGeneration;
  clauses: typeof clauses;
  comparisons: typeof comparisons;
  crons: typeof crons;
  documents: typeof documents;
  email: typeof email;
  emailTemplates: typeof emailTemplates;
  http: typeof http;
  identityVerification: typeof identityVerification;
  "lib/conditions": typeof lib_conditions;
  "lib/creatorIdentity": typeof lib_creatorIdentity;
  "lib/fieldValidation": typeof lib_fieldValidation;
  "lib/formulaEvaluator": typeof lib_formulaEvaluator;
  "lib/kbaHash": typeof lib_kbaHash;
  "lib/pdfAddendum": typeof lib_pdfAddendum;
  "lib/pdfExtractText": typeof lib_pdfExtractText;
  "lib/pdfRedlineAppend": typeof lib_pdfRedlineAppend;
  "lib/pdfSurroundingText": typeof lib_pdfSurroundingText;
  "lib/requireAuth": typeof lib_requireAuth;
  "lib/variableSubstitution": typeof lib_variableSubstitution;
  pdfGeneration: typeof pdfGeneration;
  redlines: typeof redlines;
  reminders: typeof reminders;
  routingEngine: typeof routingEngine;
  savedSignatures: typeof savedSignatures;
  sms: typeof sms;
  smsWebhook: typeof smsWebhook;
  templateVariableDetectMutations: typeof templateVariableDetectMutations;
  templates: typeof templates;
  validators: typeof validators;
  verify: typeof verify;
  viewer: typeof viewer;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
