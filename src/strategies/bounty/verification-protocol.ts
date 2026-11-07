import { Type, type Static } from '@sinclair/typebox';
export const verificationVersion='evidence-help-v1';
export const hashSchema=Type.String({pattern:'^[a-f0-9]{64}$'});
export const QuestionSchema=Type.Object({question:Type.String({minLength:1,maxLength:1600}),ruleId:Type.String({minLength:1,maxLength:120}),
  progress:Type.String({minLength:1,maxLength:1600}),tried:Type.Array(Type.String({maxLength:1000}),{maxItems:8})},{additionalProperties:false});
export type RuleQuestion=Static<typeof QuestionSchema>;
export const YieldSchema=Type.Object({expectedHash:hashSchema,intent:Type.Union(['continue','request_check','self_check','stop'].map(x=>Type.Literal(x))),
  question:QuestionSchema},{additionalProperties:false});
export const ObservationSchema=Type.Object({contractId:Type.String({minLength:1}),expectedHash:hashSchema,
  status:Type.Union(['suspected_counterexample','not_reproduced','insufficient_information'].map(x=>Type.Literal(x))),
  checkIds:Type.Array(Type.String({minLength:1}),{maxItems:8,uniqueItems:true}),ruleId:Type.String({minLength:1,maxLength:120}),
  ruleBasis:Type.String({minLength:1,maxLength:1800}),summary:Type.String({minLength:1,maxLength:1800})},{additionalProperties:false});
export type ObservationRequest=Static<typeof ObservationSchema>;
export const ResponseSchema=Type.Object({deliveryId:Type.String({minLength:1}),expectedHash:hashSchema,
  action:Type.Union(['adopt','reject','retain','uncertain'].map(x=>Type.Literal(x))),reason:Type.String({minLength:1,maxLength:1600}),
  recheckIds:Type.Optional(Type.Array(Type.String({minLength:1}),{maxItems:8}))},{additionalProperties:false});
export const RouteSchema=Type.Object({expectedHash:hashSchema,action:Type.Union(['continue','request_check','self_check','finish','stop'].map(x=>Type.Literal(x))),
  reason:Type.String({minLength:1,maxLength:1200}),question:Type.Optional(QuestionSchema)},{additionalProperties:false});
export const verificationProfile={version:verificationVersion,outputTokens:16384,workCalls:8,workMs:180000,inspectionCalls:4,inspectionMs:120000,
  decisionMs:60000,ownerReserveCalls:5,ownerReserveMs:90000,maxRounds:4,maxRequests:2,maxTools:64,maxDispatches:16};
