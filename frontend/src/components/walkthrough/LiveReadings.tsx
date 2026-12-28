"use client";
import {useEffect,useRef} from "react";
import {useEnterprise} from "@/components/chrome/EnterpriseProvider";
import {workspaceApi} from "./Walkthrough";
import {monitor} from "./monitor";
import styles from "./walk.module.css";

export function LiveReadings({assetId}:{assetId:string}){
 const {orgId,devRole}=useEnterprise();
 const host=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const node=host.current;
  if(!node||!orgId)return;
  const abort=new AbortController();
  const feed=monitor(()=>node,workspaceApi(orgId,devRole,abort.signal),abort.signal,false);
  feed.select({assetId});
  return ()=>abort.abort();
 },[orgId,devRole,assetId]);
 return <div ref={host} className={styles.readings} aria-label="Selected machine telemetry and predictions"/>;
}
