import { handleCustomerGroupsRequest } from "../../../../server/customers/groups-runtime.ts";

export const runtime = "nodejs";
export const GET = handleCustomerGroupsRequest;
export const POST = handleCustomerGroupsRequest;
export const DELETE = handleCustomerGroupsRequest;
