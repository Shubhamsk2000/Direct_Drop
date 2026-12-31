import React from 'react'
import { SocketProvider, useSocket } from './provider/SocketContext';
import P2P from './pages/P2P';
import { Route, Routes } from 'react-router-dom';
import P2PSend from './pages/P2PSend';
import P2PReceive from './pages/P2PReceive'
import Navbar from './components/Navbar';


const App = () => {
  // App-level connection: the sender's. It outlives page changes, so the sender
  // finds the same code when coming back to the send page.
  const { roomId: senderRoomId } = useSocket();

  return (
  <>
    <Navbar />
    <main className="app-container">
      <Routes>
        <Route path='/' element={<P2P />} />
        <Route path='/p2p/send' element={<P2PSend />} />
        <Route path='/p2p/receive' element={
          // The receiver's own connection; leaving the page leaves its room.
          <SocketProvider>
            <P2PReceive ownCode={senderRoomId} />
          </SocketProvider>
        } />
      </Routes>
    </main>
    </>
  )
}

export default App;