import React from 'react'
import { PuffLoader } from "react-spinners";

function ChatLoading(props) {
    return (
        <div className='w-100 d-flex justify-content-center align-items-center gap-3 py-3'
            style={{
                height: "34px",
                background: "var(--card)",
                border: "1px solid var(--border)"
            }}>
            <PuffLoader
                color='#22C55E'
                size={24}
                loading={true} />
            <span style={{ color: "var(--text)", fontFamily: "var(--font-body)" }}>Loading chats...</span>
        </div>
    )
}

export default ChatLoading
