import {createContext,useContext} from 'react';
export const InboxDraftContext=createContext(null);
export const useInboxDrafts=()=>useContext(InboxDraftContext);
