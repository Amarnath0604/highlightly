export interface Story{id:string;type:'image'|'video';mediaUrl:string;thumbnailUrl?:string;timestamp?:string}
export interface Highlight{id:string;title:string;coverImage:string;mediaCount?:number;stories:Story[]}
export interface Profile{username:string;profileImage?:string;displayName?:string}
export interface InstagramProvider{getProfile(u:string):Promise<Profile>;getHighlights(u:string):Promise<Highlight[]>}
export interface Cfg{cols:number;size:number;gap:number;bg:string;labels:boolean;border:number;bc:string;preset:string;w:number;h:number;fmt:string;q:number;rg:number;top:boolean;center:boolean}
