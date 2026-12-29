package pos.rider

class MemStoreTest : StoreContract() {
    override fun open() = MemStore()
}
