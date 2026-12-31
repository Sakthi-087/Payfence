import {z} from 'zod';
import {subscriptionSchema,preferencesSchema,accountExportSchema} from './domain';
import {ApiError,service} from '../client';

// Loaded with the dashboard, keeping the validation library out of the initial
// sign-in bundle. Treat malformed successful responses as outages, not defaults.
const listSchema=z.object({items:z.array(subscriptionSchema.safeExtend({id:z.string().min(1).max(128)})).max(1000)}).refine(value=>new Set(value.items.map(item=>item.id)).size===value.items.length);
export function parseAccountSubscriptions(value:unknown){
 const result=listSchema.safeParse(value);
 if(!result.success)throw new ApiError('Subscription data unavailable.',502);
 return result.data;
}
export function parseAccountPreferences(value:unknown){
 const result=preferencesSchema.safeParse(value);
 if(!result.success)throw new ApiError('Reminder preferences unavailable.',502);
 return result.data;
}
export const loadSubscriptions=async()=>parseAccountSubscriptions(await service.list());
export const loadPreferences=async()=>parseAccountPreferences(await service.preferences());

export async function loadAccountExport(email:string){
 const result=accountExportSchema.safeParse(await service.exportAccount());
 if(!result.success||result.data.account.email!==email)throw new ApiError('Unable to prepare a complete account export.',502);
 return result.data;
}
